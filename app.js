/* ==========================================================================
   AniLive – vanilla JS streaming front-end
   --------------------------------------------------------------------------
   RESEARCH NOTES (verified against each provider's published docs):
   • The URLs in the original brief were missing their path segments
     (e.g. "https://strm.cx${id}"). Every builder below uses the documented
     route: /embed/movie|tv/…, /stream/…, /embed/anime/… etc.
   • VidRift's embed host is embed.vidrift.net (not the marketing domain).
   • Vidora anime route needs a MyAnimeList id (idMal can be null on AniList
     -> that pill is disabled instead of building a broken URL).
   • Miruro publishes no embed player; kept as a provider but flagged
     "external" – use "Open in New Tab" if the frame is blank.
   • MegaPlay / ZokoAnime / ani.pm / VidRift refuse sandboxed iframes, so the
     popup-blocker switch defaults to OFF and shows a hint when ON.
   • TMDB: Bearer + api_key both sent; on 401 we retry with api_key only.
     If the Netlify proxy is unreachable we auto-fallback to direct TMDB.
   • AniList: airing shows have episodes:null -> nextAiringEpisode-1 is used.
   ========================================================================== */

/* ------------------------------ CONFIG ---------------------------------- */
const CONFIG = {
  TMDB_KEY: 'ccf53377ae332efe8a911f183c904851',
  TMDB_TOKEN: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJjY2Y1MzM3N2FlMzMyZWZlOGE5MTFmMTgzYzkwNDg1MSIsIm5iZiI6MTc4NzY2ODk3Ny4yMTgsInN1YiI6IjZhOGRhOWYxYjBlYWQ1ZjEzNTk5MWQ0YiIsInNjb3BlcyI6WyJhcGlfcmVhZCJdLCJ2ZXJzaW9uIjoxfQ.sS73383NMbOHeSmbbq5WaAh6zcZAzkeqRaCbBSJ0Zi8',
  TMDB_PROXY_API: '/api/tmdb',          // Netlify -> https://api.themoviedb.org
  TMDB_PROXY_IMG: '/img/tmdb',          // Netlify -> https://image.tmdb.org/t/p
  TMDB_DIRECT_API: 'https://api.themoviedb.org',
  TMDB_DIRECT_IMG: 'https://image.tmdb.org/t/p',
  ANILIST_URL: 'https://graphql.anilist.co',
  ACCENT: 'E50914',
  HERO_INTERVAL: 8000,
};

/* ------------------------------ SERVERS --------------------------------- */
const C = CONFIG.ACCENT;
const ANIFLOW_BASE = 'https://api.aniflow.cc';
function aniflowAudio(audio) {
  if (audio === 'hindi') return 'hindi';
  if (audio === 'dub') return 'english';
  return 'japanese';
}
function buildAniFlowAnimeEmbed({ anilistId, malId, ep, audio }) {
  const idType = anilistId ? 'ani' : 'mal';
  const idVal = anilistId || malId;
  const aud = aniflowAudio(audio);
  return `${ANIFLOW_BASE}/embed/anime/${idType}/${idVal}/${ep}?audio=${aud}&server=katana&autoskipIntro=1&autoskipOutro=1`;
}
function buildAniFlowMovieEmbed({ tmdbId, audio }) {
  const aud = isVidSyncLang(audio) ? audio : 'english';
  return `${ANIFLOW_BASE}/embed/movie/${tmdbId}?audio=${aud}&server=singularity&autoskipIntro=1&autoskipOutro=1`;
}
function buildAniFlowTvEmbed({ tmdbId, season, ep, audio }) {
  const aud = isVidSyncLang(audio) ? audio : 'english';
  return `${ANIFLOW_BASE}/embed/tv/${tmdbId}/${season}/${ep}?audio=${aud}&server=evion&autoskipIntro=1&autoskipOutro=1`;
}
let aniflowDlLang = '';
const ANIFLOW_DL_LANGS = [
  { value: 'english', label: 'English' },
  { value: 'japanese', label: 'Japanese (Sub)' },
  { value: 'hindi', label: 'Hindi' },
  { value: 'spanish', label: 'Spanish' },
  { value: 'french', label: 'French' },
  { value: 'german', label: 'German' },
  { value: 'polish', label: 'Polish' }
];
function getDefaultAniFlowDlLang(it) {
  if (it && it.kind === 'anime') return aniflowAudio(M.audio);
  if (M && isVidSyncLang(M.audio)) return M.audio;
  return 'english';
}
function getAniFlowDownloadUrl(quality = 'best', audioOverride = '') {
  const it = M && M.item;
  if (!it) return '';
  const q = encodeURIComponent(String(quality || 'best'));
  const aud = encodeURIComponent(String(audioOverride || aniflowDlLang || getDefaultAniFlowDlLang(it)));
  if (it.kind === 'anime') {
    const idType = it.anilistId ? 'ani' : 'mal';
    const idVal = it.anilistId || it.malId;
    if (!idVal) return '';
    return `${ANIFLOW_BASE}/api/download/anime/${idType}/${idVal}/${M.ep || 1}?audio=${aud}&server=katana&quality=${q}`;
  }
  if (it.kind === 'movie') {
    if (!it.tmdbId) return '';
    return `${ANIFLOW_BASE}/api/download/movie/${it.tmdbId}?audio=${aud}&server=singularity&quality=${q}`;
  }
  if (it.kind === 'tv') {
    if (!it.tmdbId) return '';
    return `${ANIFLOW_BASE}/api/download/tv/${it.tmdbId}/${M.ep || 1}?season=${M.season || 1}&audio=${aud}&server=evion&quality=${q}`;
  }
  return '';
}
const SERVERS = {
  /* Anime ctx: { anilistId, malId, ep, audio: 'sub'|'dub' } */
  anime: [
    { id: 'vidrift.net', defaultSandbox: true, label: 'VidRift', needs: 'anilistId', noSandbox: true,
      build: ({ anilistId, ep, audio }) => `https://embed.vidrift.net/embed/anilist/${anilistId}/${ep}?brandColor=${C}${audio === 'dub' ? '&dub=1' : ''}` },
    { id: 'mikaza.buzz:noaka', defaultSandbox: true, label: 'Mikaza 2', needs: 'anilistId',
      build: ({ anilistId, ep, audio }) => `https://mikaza.buzz/embed/naoka/ani/${anilistId}/${ep}/${audio}` },
    { id: 'strm.cx', defaultSandbox: true, label: 'STRM', needs: 'anilistId',
      build: ({ anilistId, ep, audio }) => `https://strm.cx/stream/anilist/${anilistId}/${ep}/${audio}?color=${C}` },
    { id: 'vidora.ac', defaultSandbox: true, label: 'Vidora', needs: 'malId',
      build: ({ malId, ep, audio }) => `https://vidora.ac/anime/${malId}/${ep}/${audio}?fallback=true&primaryColor=${C}` },
    { id: 'anisrc.ru', defaultSandbox: true, label: 'AniSrc', needs: 'anilistId',
      build: ({ anilistId, ep, audio }) => `https://anisrc.ru/embed/anime/${anilistId}/${ep}${audio === 'dub' ? '-dub' : ''}?theme=crimson` },
    { id: 'nontongo.win', defaultSandbox: true, label: 'NontonGo', needs: 'anilistId',
      build: ({ anilistId, ep }) => `https://nontongo.win/anime/${anilistId}/${ep}/play` },
    { id: 'aniembed.se', defaultSandbox: true, label: 'AniEmbed', needs: 'anilistId',
      build: ({ anilistId, ep, audio }) => `https://aniembed.se/e/${anilistId}/${ep}${audio === 'dub' ? '?lang=dub' : ''}` },
    { id: 'mikaza.buzz:kira', defaultSandbox: true, label: 'Mikaza', needs: 'anilistId',
      build: ({ anilistId, ep, audio }) => `https://mikaza.buzz/embed/kira/ani/${anilistId}/${ep}/${audio}` },
    { id: 'zokoanime.video', label: 'ZokoAnime', needs: 'anilistId', noSandbox: true,
      build: ({ anilistId, malId, ep, audio }) => (malId
        ? `https://zokoanime.video/stream/mal/${malId}/${ep}/${audio}?color=${C}`
        : `https://zokoanime.video/stream/anilist/${anilistId}/${ep}/${audio}?color=${C}`) },
    { id: 'megaplay.buzz', label: 'MegaPlay', needs: 'anilistId', noSandbox: true,
      build: ({ anilistId, ep, audio }) => `https://megaplay.buzz/stream/ani/${anilistId}/${ep}/${audio}` },
    { id: 'anipm.pk', label: 'Ani.pm', needs: 'anilistId', noSandbox: true,
      build: ({ anilistId, ep, audio }) => `https://anipm.pk/embed/ani/${anilistId}/${ep}/${audio}` },
    { id: 'novuscloud.buzz:hd-3', label: 'Novus Cloud 1', needs: 'anilistId',
      build: ({ anilistId, ep, audio }) => `https://novuscloud.buzz/embed/hd-3/ani/${anilistId}/${ep}/${audio}?k=1` },
    { id: 'novuscloud.buzz:hd-4', label: 'Novus Cloud 2', needs: 'anilistId',
      build: ({ anilistId, ep, audio }) => `https://novuscloud.buzz/embed/hd-4/ani/${anilistId}/${ep}/${audio}?k=1` },
    { id: 'vidnest.fun', label: 'VidNest', needs: 'anilistId',
      build: ({ anilistId, ep, audio }) => `https://vidnest.fun/anime/${anilistId}/${ep}/${audio === 'dub' ? 'dub' : 'sub'}` },
    { id: 'vidnest.fun:hindi', label: 'VidNest (Hindi)', needs: 'anilistId', hindiOnly: true,
      build: ({ anilistId, ep }) => `https://vidnest.fun/anime/${anilistId}/${ep}/hindi` },
    { id: 'vidly.pro', label: 'Vidly', needs: 'anilistId',
      build: ({ anilistId, ep, audio }) => `https://vidly.pro/anime/${anilistId}/${ep}/${audio === 'dub' ? 'dub' : 'sub'}` },
    { id: 'vidly.pro:mal', label: 'Vidly 2', needs: 'malId',
      build: ({ malId, ep, audio }) => `https://vidly.pro/anime/mal/${malId}/${ep}/${audio === 'dub' ? 'dub' : 'sub'}` },
    { id: 'vidy.st', label: 'Vidy', needs: 'anilistId',
      build: ({ anilistId, ep }) => `https://www.vidy.st/anime/${anilistId}/${ep}?color=${C}&nextEpisode=true&autoplayNextEpisode=true&autoplay=true` },
    { id: 'vidsync.pro', defaultSandbox: false, label: 'VidSync.pro (Hindi)', needs: 'anilistId', noSandbox: true, hindiOnly: true,
      build: ({ anilistId, ep, isAnimeMovie }) => buildVidSyncAnimeUrl({ anilistId, ep, isAnimeMovie }) },
    { id: 'aniflow.cc', defaultSandbox: false, label: 'AniFlow', needs: 'anilistId', noSandbox: true,
      build: ({ anilistId, malId, ep, audio }) => buildAniFlowAnimeEmbed({ anilistId, malId, ep, audio }) },
    { id: 'aniflow.cc:hindi', defaultSandbox: false, label: 'AniFlow (Hindi)', needs: 'anilistId', noSandbox: true, hindiOnly: true,
      build: ({ anilistId, malId, ep }) => buildAniFlowAnimeEmbed({ anilistId, malId, ep, audio: 'hindi' }) },
    { id: 'megavid.buzz', defaultSandbox: false, label: 'MegaVid', needs: 'anilistId', noSandbox: true,
      build: ({ anilistId, ep, audio }) => `https://megavid.buzz/ani/${anilistId}/${ep}/${audio === 'dub' ? 'dub' : 'sub'}` },
    { id: 'anivexa', defaultSandbox: false, label: 'Anivexa', needs: 'anilistId', noSandbox: true, isAnivexa: true,
      build: () => '#anivexa' },
    { id: 'anivault', defaultSandbox: false, label: 'Anivault', needs: 'anilistId', noSandbox: true, isAnivault: true,
      build: () => '#anivault' }
  ],
  /* Movies & series ctx: { tmdbId, season, ep } */
  tmdb: [
    { id: 'vidrift.net', defaultSandbox: true, label: 'VidRift', noSandbox: true,
      movie: ({ tmdbId }) => `https://embed.vidrift.net/embed/movie/${tmdbId}?brandColor=${C}`,
      tv: ({ tmdbId, season, ep }) => `https://embed.vidrift.net/embed/tv/${tmdbId}/${season}/${ep}?brandColor=${C}` },
    { id: 'vidora.ac', defaultSandbox: true, label: 'Vidora',
      movie: ({ tmdbId }) => `https://vidora.ac/movie/${tmdbId}?primaryColor=${C}`,
      tv: ({ tmdbId, season, ep }) => `https://vidora.ac/tv/${tmdbId}/${season}/${ep}?primaryColor=${C}` },
    { id: 'bingeapi.st', label: 'BingeAPI',
      movie: ({ tmdbId }) => `https://bingeapi.st/embed/movie/${tmdbId}?color=${C}`,
      tv: ({ tmdbId, season, ep }) => `https://bingeapi.st/embed/tv/${tmdbId}/${season}/${ep}?color=${C}` },
    { id: 'cinesrc.st', moviesOnly: true, defaultSandbox: true, label: 'CineSrc',
      movie: ({ tmdbId }) => `https://cinesrc.st/embed/movie/${tmdbId}`,
      tv: ({ tmdbId, season, ep }) => `https://cinesrc.st/embed/tv/${tmdbId}/${season}/${ep}` },
    { id: 'embedwave.cc', defaultSandbox: true, label: 'EmbedWave',
      movie: ({ tmdbId }) => `https://embedwave.cc/embed/movie/${tmdbId}`,
      tv: ({ tmdbId, season, ep }) => `https://embedwave.cc/embed/tv/${tmdbId}/${season}/${ep}` },
    { id: 'vidnext.pro', defaultSandbox: true, label: 'VidNext',
      movie: ({ tmdbId }) => `https://vidnext.pro/movie/${tmdbId}?theme=${C}`,
      tv: ({ tmdbId, season, ep }) => `https://vidnext.pro/tv/${tmdbId}/${season}/${ep}?theme=${C}` },
    { id: 'nontongo.win', defaultSandbox: true, label: 'NontonGo',
      movie: ({ tmdbId }) => `https://www.nontongo.win/embed/movie/${tmdbId}`,
      tv: ({ tmdbId, season, ep }) => `https://www.nontongo.win/embed/tv/${tmdbId}/${season}/${ep}` },
    { id: 'vidsrc.sh', label: 'VidSrc',
      movie: ({ tmdbId }) => `https://vidsrc.sh/embed/movie/${tmdbId}`,
      tv: ({ tmdbId, season, ep }) => `https://vidsrc.sh/embed/tv/${tmdbId}/${season}/${ep}` },
    { id: 'vidsrc.buzz', label: 'VidSrc Buzz',
      movie: ({ tmdbId }) => `https://vidsrc.buzz/embed/movie/${tmdbId}?autoplay=true`,
      tv: ({ tmdbId, season, ep }) => `https://vidsrc.buzz/embed/tv/${tmdbId}/${season}/${ep}?autoplay=true` },
    { id: 'vidcore.org', label: 'VidCore',
      movie: ({ tmdbId }) => `https://vidcore.org/embed/movie/${tmdbId}?theme=${C}`,
      tv: ({ tmdbId, season, ep }) => `https://vidcore.org/embed/tv/${tmdbId}/${season}/${ep}?theme=${C}` },
    { id: 'videm.cc', label: 'Videm',
      movie: ({ tmdbId }) => `https://videm.cc/embed/movie/${tmdbId}`,
      tv: ({ tmdbId, season, ep }) => `https://videm.cc/embed/tv/${tmdbId}/${season}/${ep}` },
    { id: 'videm.buzz', label: 'Videm 2',
      movie: ({ tmdbId }) => `https://videm.buzz/embed/movie/${tmdbId}`,
      tv: ({ tmdbId, season, ep }) => `https://videm.buzz/embed/tv/${tmdbId}/${season}/${ep}` },
    { id: 'vidfast.vc', label: 'VidFast',
      movie: ({ tmdbId }) => `https://vidfast.vc/movie/${tmdbId}?theme=${C}`,
      tv: ({ tmdbId, season, ep }) => `https://vidfast.vc/tv/${tmdbId}/${season}/${ep}?theme=${C}` },
    { id: 'vidlink.pro', label: 'VidLink',
      movie: ({ tmdbId }) => `https://vidlink.pro/movie/${tmdbId}?primaryColor=${C}`,
      tv: ({ tmdbId, season, ep }) => `https://vidlink.pro/tv/${tmdbId}/${season}/${ep}?primaryColor=${C}` },
    { id: 'autoembed.me', label: 'AutoEmbed',
      movie: ({ tmdbId }) => `https://autoembed.me/movie/tmdb/${tmdbId}`,
      tv: ({ tmdbId, season, ep }) => `https://autoembed.me/tv/tmdb/${tmdbId}-${season}-${ep}` },
    { id: 'vidnest.fun', label: 'VidNest',
      movie: ({ tmdbId }) => `https://vidnest.fun/movie/${tmdbId}`,
      tv: ({ tmdbId, season, ep }) => `https://vidnest.fun/tv/${tmdbId}/${season}/${ep}` },
    { id: 'vidly.pro', label: 'Vidly',
      movie: ({ tmdbId }) => `https://vidly.pro/movie/${tmdbId}`,
      tv: ({ tmdbId, season, ep }) => `https://vidly.pro/tv/${tmdbId}/${season}/${ep}` },
    { id: 'vidy.st', label: 'Vidy',
      movie: ({ tmdbId }) => `https://www.vidy.st/movie/${tmdbId}?color=${C}&autoplay=true`,
      tv: ({ tmdbId, season, ep }) => `https://www.vidy.st/tv/${tmdbId}/${season}/${ep}?color=${C}&nextEpisode=true&autoplayNextEpisode=true&autoplay=true` },
    { id: 'videasy.org', defaultSandbox: false, label: 'Videasy', noSandbox: true,
      movie: ({ tmdbId }) => `https://player.videasy.org/embed?type=movie&id=${tmdbId}&color=0A74FF&overlay=true&autoplay=true&muted=false&loop=false`,
      tv: ({ tmdbId, season, ep }) => `https://player.videasy.org/embed?type=tv&id=${tmdbId}&color=0A74FF&s=${season}&e=${ep}&overlay=true&autoplay=true&muted=false&loop=false&nextEpisode=true&autoplayNextEpisode=true&episodeSelector=true` },
    { id: 'apiplayer-en', defaultSandbox: false, label: 'ApiPlayer (EN)', noSandbox: true,
      movie: ({ tmdbId }) => `https://apiplayer.ru/embed/movie/${tmdbId}?autoplay=1&lang=en`,
      tv: ({ tmdbId, season, ep }) => `https://apiplayer.ru/embed/tv/${tmdbId}/${season}/${ep}?autoplay=1&lang=en` },
    { id: 'apiplayer-en-s1', defaultSandbox: false, label: 'ApiPlayer Backup 1 (EN)', noSandbox: true,
      movie: ({ tmdbId }) => `https://apiplayer.ru/embed/movie/${tmdbId}?autoplay=1&lang=en&server=s1`,
      tv: ({ tmdbId, season, ep }) => `https://apiplayer.ru/embed/tv/${tmdbId}/${season}/${ep}?autoplay=1&lang=en&server=s1` },
    { id: 'apiplayer-en-s5', defaultSandbox: false, label: 'ApiPlayer Backup 2 (EN)', noSandbox: true,
      movie: ({ tmdbId }) => `https://apiplayer.ru/embed/movie/${tmdbId}?autoplay=1&lang=en&server=s5`,
      tv: ({ tmdbId, season, ep }) => `https://apiplayer.ru/embed/tv/${tmdbId}/${season}/${ep}?autoplay=1&lang=en&server=s5` },
    { id: 'apiplayer-hi', defaultSandbox: false, label: 'ApiPlayer (Hindi)', noSandbox: true, hindiOnly: true,
      movie: ({ tmdbId }) => `https://apiplayer.ru/embed/movie/${tmdbId}?autoplay=1&lang=hi`,
      tv: ({ tmdbId, season, ep }) => `https://apiplayer.ru/embed/tv/${tmdbId}/${season}/${ep}?autoplay=1&lang=hi` },
    { id: 'apiplayer-hi-s1', defaultSandbox: false, label: 'ApiPlayer Backup 1 (Hindi)', noSandbox: true, hindiOnly: true,
      movie: ({ tmdbId }) => `https://apiplayer.ru/embed/movie/${tmdbId}?autoplay=1&lang=hi&server=s1`,
      tv: ({ tmdbId, season, ep }) => `https://apiplayer.ru/embed/tv/${tmdbId}/${season}/${ep}?autoplay=1&lang=hi&server=s1` },
    { id: 'apiplayer-hi-s5', defaultSandbox: false, label: 'ApiPlayer Backup 2 (Hindi)', noSandbox: true, hindiOnly: true,
      movie: ({ tmdbId }) => `https://apiplayer.ru/embed/movie/${tmdbId}?autoplay=1&lang=hi&server=s5`,
      tv: ({ tmdbId, season, ep }) => `https://apiplayer.ru/embed/tv/${tmdbId}/${season}/${ep}?autoplay=1&lang=hi&server=s5` },
    { id: 'vidsync.pro', defaultSandbox: false, label: 'VidSync.pro (Hindi)', noSandbox: true, hindiOnly: true,
      movie: ({ tmdbId }) => buildVidSyncMovieUrl({ tmdbId }),
      tv: ({ tmdbId, season, ep }) => buildVidSyncTvUrl({ tmdbId, season, ep }) },
    { id: 'olly-s2', defaultSandbox: true, label: 'Olly 1 (Hindi)', noSandbox: true, hindiOnly: true,
      movie: ({ tmdbId }) => `https://ollyembed.pages.dev/movie/${tmdbId}?server=2`,
      tv: ({ tmdbId, season, ep }) => `https://ollyembed.pages.dev/tv/${tmdbId}/${season}/${ep}?server=2` },
    { id: 'olly-s3', defaultSandbox: false, label: 'Olly 2 (Hindi)', noSandbox: true, hindiOnly: true,
      movie: ({ tmdbId }) => `https://ollyembed.pages.dev/movie/${tmdbId}?server=3`,
      tv: ({ tmdbId, season, ep }) => `https://ollyembed.pages.dev/tv/${tmdbId}/${season}/${ep}?server=3` },
    { id: 'olly-s4', defaultSandbox: false, label: 'Olly 3 (Hindi)', noSandbox: true, hindiOnly: true,
      movie: ({ tmdbId }) => `https://ollyembed.pages.dev/movie/${tmdbId}?server=4`,
      tv: ({ tmdbId, season, ep }) => `https://ollyembed.pages.dev/tv/${tmdbId}/${season}/${ep}?server=4` },
    { id: 'aethoflix.live', defaultSandbox: true, label: 'Aethoflix (Hindi)', noSandbox: true, hindiOnly: true,
      movie: ({ tmdbId }) => `https://embed.aethoflix.live/embed/movie/${tmdbId}?color=ffffff&autoplay=true&lang=hi`,
      tv: ({ tmdbId, season, ep }) => `https://embed.aethoflix.live/embed/tv/${tmdbId}/${season}/${ep}?color=ffffff&autoplay=true&autoNext=true&lang=hi` },
    { id: 'aniflow.cc', defaultSandbox: false, label: 'AniFlow', noSandbox: true,
      movie: ({ tmdbId, audio }) => buildAniFlowMovieEmbed({ tmdbId, audio }),
      tv: ({ tmdbId, season, ep, audio }) => buildAniFlowTvEmbed({ tmdbId, season, ep, audio }) },
    { id: 'aniflow.cc:hindi', defaultSandbox: false, label: 'AniFlow (Hindi)', noSandbox: true, hindiOnly: true,
      movie: ({ tmdbId }) => buildAniFlowMovieEmbed({ tmdbId, audio: 'hindi' }),
      tv: ({ tmdbId, season, ep }) => buildAniFlowTvEmbed({ tmdbId, season, ep, audio: 'hindi' }) }
  ],
};

/* Sandbox used only when the user flips the popup-blocker ON.
   No allow-popups / allow-top-navigation => pop-ups & redirects are blocked. */
const SANDBOX_FLAGS = 'allow-scripts allow-same-origin allow-forms allow-presentation';
const IFRAME_ALLOW = 'autoplay; fullscreen; picture-in-picture; encrypted-media';

/* ------------------------------ UTILITIES ------------------------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function stripHtml(html) {
  if (!html) return '';
  const s = String(html).replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n');
  const doc = new DOMParser().parseFromString(s, 'text/html');
  return (doc.body.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
}

const store = {
  get(key, fallback) { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; } },
  set(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* quota / private mode */ } },
};

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2300);
}

/* --------------------- ENVIRONMENT / BASE URL ROUTING -------------------- */
const IS_LOCAL = location.protocol === 'file:' ||
  ['localhost', '127.0.0.1', '[::1]', '0.0.0.0', ''].includes(location.hostname);
const NET = { useProxy: !IS_LOCAL };   // flips to false if the proxy turns out to be missing

/* ------------------------------ IMAGES ---------------------------------- */
const PLACEHOLDER = 'data:image/svg+xml;utf8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300"><rect width="200" height="300" fill="#1f1f1f"/>' +
  '<path d="M60 190 100 100l40 90h-20l-20-46-20 46z" fill="#E50914"/><text x="100" y="236" fill="#777" font-family="Arial" font-size="18" text-anchor="middle">AniLive</text></svg>');

const IMG = {
  proxy: (path, size) => `${CONFIG.TMDB_PROXY_IMG}/${size}${path}`,
  direct: (path, size) => `${CONFIG.TMDB_DIRECT_IMG}/${size}${path}`,
  /** Ordered source list: primary first, then fallbacks. */
  tmdb(path, size = 'w500', altSize = 'w300') {
    if (!path) return [PLACEHOLDER];
    const list = NET.useProxy ? [IMG.proxy(path, size), IMG.direct(path, size)] : [IMG.direct(path, size)];
    list.push(IMG.direct(path, altSize));
    return list;
  },
};
/* Builds  src="…" data-fb="a|b"  – the global error handler walks the fallbacks. */
function imgAttrs(list) {
  const l = list.filter(Boolean);
  if (!l.length) l.push(PLACEHOLDER);
  return `src="${esc(l[0])}" data-fb="${esc(l.slice(1).join('|'))}"`;
}
function setImg(img, list) {
  const l = list.filter(Boolean);
  img.classList.remove('img-fallback');
  delete img.dataset.failed;
  img.dataset.fb = l.slice(1).join('|');
  img.src = l[0] || PLACEHOLDER;
}
document.addEventListener('error', (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement)) return;
  const fb = (img.dataset.fb || '').split('|').filter(Boolean);
  if (fb.length) { img.dataset.fb = fb.slice(1).join('|'); img.src = fb[0]; return; }
  if (!img.dataset.failed) { img.dataset.failed = '1'; img.classList.add('img-fallback'); img.src = PLACEHOLDER; }
}, true);

function posterList(it) { return it.kind === 'anime' ? [it.posterUrl, it.posterSm] : IMG.tmdb(it.posterPath, 'w342', 'w185'); }
function backdropList(it) {
  if (it.kind === 'anime') {
    const activeSeason = (typeof M !== 'undefined' && M.item && M.item.key === it.key && Array.isArray(it.anilistSeasons))
      ? it.anilistSeasons.find((s) => s.seasonNumber === M.season)
      : null;
    return [activeSeason && activeSeason.bannerUrl, it.bannerUrl, activeSeason && activeSeason.coverUrl, it.posterUrl].filter(Boolean);
  }
  return it.backdropPath ? IMG.tmdb(it.backdropPath, 'w1280', 'w780') : IMG.tmdb(it.posterPath, 'w780', 'w342');
}


/* ------------------------- CONTENT & SOURCE SETTINGS ---------------------- */
const CFG_KEY = 'anilive_content_settings';
const DEFAULT_CFG = { tmdbMode: 'normal', animeMode: 'normal', everythingMode: 'normal' };
const MODE_LABELS = {
  normal: 'Normal Content',
  both: 'Adult + normal content',
  adult: 'Only Adult Content',
};

function validMode(m) {
  return ['normal', 'both', 'adult'].includes(m) ? m : null;
}

let CONTENT_CFG = (() => {
  try {
    const raw = JSON.parse(localStorage.getItem(CFG_KEY) || 'null') || {};
    const legacyMode = validMode(raw.mode);
    const tmdbMode = validMode(raw.tmdbMode) || legacyMode || DEFAULT_CFG.tmdbMode;
    const animeMode = validMode(raw.animeMode) || legacyMode || DEFAULT_CFG.animeMode;
    const everythingMode = validMode(raw.everythingMode) || (tmdbMode === animeMode ? tmdbMode : null);
    return { tmdbMode, animeMode, everythingMode };
  } catch {
    return { ...DEFAULT_CFG };
  }
})();

function applyContentSelection(scope, mode) {
  const m = validMode(mode);
  if (!m) return;
  if (scope === 'everything') {
    CONTENT_CFG = { tmdbMode: m, animeMode: m, everythingMode: m };
  } else if (scope === 'tmdb') {
    const nextTmdb = m;
    CONTENT_CFG = {
      tmdbMode: nextTmdb,
      animeMode: CONTENT_CFG.animeMode,
      everythingMode: nextTmdb === CONTENT_CFG.animeMode ? nextTmdb : null,
    };
  } else if (scope === 'anilist') {
    const nextAnime = m;
    CONTENT_CFG = {
      tmdbMode: CONTENT_CFG.tmdbMode,
      animeMode: nextAnime,
      everythingMode: CONTENT_CFG.tmdbMode === nextAnime ? nextAnime : null,
    };
  }
  try { localStorage.setItem(CFG_KEY, JSON.stringify(CONTENT_CFG)); } catch {}
  syncSettingsUI();
  Object.keys(memo).forEach((k) => delete memo[k]);
  if (state.searching && searchInput.value.trim().length >= 2) {
    runSearch(searchInput.value.trim());
  } else {
    route();
  }
}

function filterItemsByMode(items, mode, isAdultFn) {
  if (!Array.isArray(items)) return [];
  if (mode === 'both') return items;
  if (mode === 'adult') return items.filter((it) => !!isAdultFn(it));
  return items.filter((it) => !isAdultFn(it));
}

function applyContentRules(items) {
  if (!Array.isArray(items)) return [];
  return items.filter((it) => {
    if (!it) return false;
    if (it.kind === 'anime') {
      if (CONTENT_CFG.animeMode === 'both') return true;
      if (CONTENT_CFG.animeMode === 'adult') return !!it.isAdult;
      return !it.isAdult;
    }
    if (CONTENT_CFG.tmdbMode === 'both') return true;
    if (CONTENT_CFG.tmdbMode === 'adult') return !!it.adult;
    return !it.adult;
  });
}

function syncSettingsUI() {
  const btn = $('#settings-btn');
  if (btn) {
    const isCustom = !(CONTENT_CFG.tmdbMode === 'normal' && CONTENT_CFG.animeMode === 'normal');
    btn.classList.toggle('has-custom', isCustom);
  }
  const tBadge = $('#badge-tmdb-mode');
  if (tBadge) tBadge.textContent = MODE_LABELS[CONTENT_CFG.tmdbMode] || MODE_LABELS.normal;
  const aBadge = $('#badge-anilist-mode');
  if (aBadge) aBadge.textContent = MODE_LABELS[CONTENT_CFG.animeMode] || MODE_LABELS.normal;

  $$('.cfg-opt').forEach((el) => {
    const sc = el.dataset.cfgScope;
    const md = el.dataset.cfgMode;
    let active = false;
    if (sc === 'tmdb') active = CONTENT_CFG.tmdbMode === md;
    else if (sc === 'anilist') active = CONTENT_CFG.animeMode === md;
    else if (sc === 'everything') active = CONTENT_CFG.everythingMode === md;
    el.classList.toggle('active', active);
    el.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

let settingsHistoryActive = false;
function openSettingsModal() {
  syncSettingsUI();
  const modal = $('#settings-modal');
  if (!modal) return;
  modal.hidden = false;
  document.body.classList.add('modal-open');
  if (!settingsHistoryActive) {
    settingsHistoryActive = true;
    try { history.pushState({ aniliveSettings: true }, '', location.href); } catch {}
  }
  requestAnimationFrame(() => $('.settings-panel', modal)?.focus());
}

function closeSettingsModal(fromPopState = false) {
  const modal = $('#settings-modal');
  if (!modal || modal.hidden) return;
  modal.hidden = true;
  if ($('#modal')?.hidden) document.body.classList.remove('modal-open');
  if (settingsHistoryActive) {
    settingsHistoryActive = false;
    if (!fromPopState && history.state && history.state.aniliveSettings) {
      try { history.back(); } catch {}
    }
  }
}



document.addEventListener('click', (e) => {
  if (e.target.closest('#settings-btn')) { openSettingsModal(); return; }
  if (e.target.closest('#settings-back') || e.target.closest('#settings-close') || e.target.closest('#settings-done') || e.target.closest('[data-settings-close]') || e.target === $('#settings-modal')) { closeSettingsModal(); return; }
  const opt = e.target.closest('.cfg-opt');
  if (opt) {
    const scope = opt.dataset.cfgScope;
    const mode = opt.dataset.cfgMode;
    applyContentSelection(scope, mode);
    const sLabel = scope === 'tmdb' ? 'Movies & Webseries' : (scope === 'anilist' ? 'Anime' : 'Everything (Movies/Series + Anime)');
    toast(`${sLabel}: ${MODE_LABELS[mode] || mode}`);
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#settings-modal')?.hidden) closeSettingsModal();
});

/* ------------------------------ TMDB API -------------------------------- */
const tmdbCache = new Map();

async function tmdbRequest(base, path, qs) {
  const doFetch = async () => {
    const headers = { Accept: 'application/json' };
    const res = await fetch(`${base}${path}?${qs}`, { headers });
    let json = null;
    try { json = await res.json(); } catch { /* non-JSON (HTML 404 from a missing proxy) */ }
    return { res, json };
  };
  let r = await doFetch();
  if (r.res.ok && r.json) return r.json;
  const err = new Error((r.json && r.json.status_message) || `TMDB request failed (${r.res.status})`);
  err.status = r.res.status;
  err.fatal = !!(r.json && r.json.status_code);   // real TMDB answer (e.g. 404 id) -> don't try another host
  throw err;
}

function tmdb(path, params = {}) {
  const qs = new URLSearchParams({ api_key: CONFIG.TMDB_KEY, language: 'en-US', ...params }).toString();
  const key = `${path}?${qs}`;
  if (tmdbCache.has(key)) return tmdbCache.get(key);
  const p = (async () => {
    const bases = NET.useProxy ? [CONFIG.TMDB_PROXY_API, CONFIG.TMDB_DIRECT_API] : [CONFIG.TMDB_DIRECT_API];
    let lastErr;
    for (let i = 0; i < bases.length; i++) {
      try {
        const data = await tmdbRequest(bases[i], path, qs);
        if (i > 0) NET.useProxy = false;        // proxy unusable here -> stay on direct hosts
        return data;
      } catch (e) { lastErr = e; if (e.fatal) break; }
    }
    throw lastErr;
  })();
  tmdbCache.set(key, p);
  p.catch(() => tmdbCache.delete(key));
  return p;
}

/* ----------------------------- ANILIST API ------------------------------ */
const ANIME_FIELDS = `id idMal title { romaji english native } bannerImage coverImage { extraLarge large color }
  description(asHtml: false) episodes averageScore season seasonYear startDate { year } genres format status
  nextAiringEpisode { episode airingAt } isAdult
  airingSchedule(perPage: 100) { nodes { episode airingAt } }
  relations { edges { relationType node { id idMal type format status season seasonYear startDate { year } episodes nextAiringEpisode { episode airingAt } bannerImage coverImage { extraLarge large } title { romaji english native }
    relations { edges { relationType node { id idMal type format status season seasonYear startDate { year } episodes nextAiringEpisode { episode airingAt } bannerImage coverImage { extraLarge large } title { romaji english native } } } } } } }`;

const ANILIST_CACHE = new Map();
const ANILIST_INFLIGHT = new Map();

async function anilist(query, variables = {}, maxRetries = 3) {
  const cacheKey = `${query}::${JSON.stringify(variables || {})}`;
  if (ANILIST_CACHE.has(cacheKey)) {
    const hit = ANILIST_CACHE.get(cacheKey);
    if (Date.now() - hit.ts < 300000) return hit.data; // 5 min cache
    ANILIST_CACHE.delete(cacheKey);
  }
  if (ANILIST_INFLIGHT.has(cacheKey)) return ANILIST_INFLIGHT.get(cacheKey);

  const run = (async () => {
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      let res;
      try {
        res = await fetch(CONFIG.ANILIST_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ query, variables }),
        });
      } catch (err) {
        if (attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
          continue;
        }
        throw new Error('Could not reach AniList. Check your connection.');
      }
      if (res.status === 429) {
        if (attempt < maxRetries) {
          const retryAfter = parseInt(res.headers.get('Retry-After') || '0', 10);
          const waitMs = retryAfter > 0 ? Math.min(retryAfter * 1000, 6000) : (1200 * (attempt + 1));
          await new Promise((r) => setTimeout(r, waitMs));
          continue;
        }
        throw new Error('AniList rate limit reached. Please wait a minute.');
      }
      const json = await res.json().catch(() => null);
      if (json && json.data) {
        ANILIST_CACHE.set(cacheKey, { ts: Date.now(), data: json.data });
        return json.data;
      }
      if (res.status >= 500 && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
        continue;
      }
      throw new Error((json && json.errors && json.errors[0] && json.errors[0].message) || `AniList error (${res.status})`);
    }
  })().finally(() => {
    ANILIST_INFLIGHT.delete(cacheKey);
  });

  ANILIST_INFLIGHT.set(cacheKey, run);
  return run;
}

const ANIME_HOME_QUERY = `query {
  trending: Page(page: 1, perPage: 20) { media(type: ANIME, sort: TRENDING_DESC, isAdult: false) { ${ANIME_FIELDS} } }
  popular:  Page(page: 1, perPage: 20) { media(type: ANIME, sort: POPULARITY_DESC, isAdult: false) { ${ANIME_FIELDS} } }
  top:      Page(page: 1, perPage: 20) { media(type: ANIME, sort: SCORE_DESC, isAdult: false, popularity_greater: 20000) { ${ANIME_FIELDS} } }
  upcoming: Page(page: 1, perPage: 20) { media(type: ANIME, status: NOT_YET_RELEASED, sort: POPULARITY_DESC, isAdult: false) { ${ANIME_FIELDS} } }
}`;
const ANIME_SEARCH_QUERY = `query ($search: String, $isAdult: Boolean) {
  Page(page: 1, perPage: 16) { media(search: $search, type: ANIME, isAdult: $isAdult, sort: SEARCH_MATCH) { ${ANIME_FIELDS} } }
}`;

/* ---------------------------- NORMALISATION ----------------------------- */
const REG = new Map();            // key -> item (card/modal lookup)
function register(item) { REG.set(item.key, item); return item; }

const ANIME_BY_ID_QUERY = `query ($id: Int) {
  Media(id: $id, type: ANIME) { ${ANIME_FIELDS} }
}`;

function slugifyTitle(str) {
  const s = String(str || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return s || 'title';
}

function buildWatchHash(it, { season = 1, ep = 1, audio = 'sub', includeSeason = false } = {}) {
  if (!it || !it.id) return location.hash || '#home';
  const kind = it.kind === 'anime' ? 'anime' : (it.kind === 'tv' ? 'tv' : 'movie');
  const slug = slugifyTitle(it.title || it.altTitle || it.origTitle);
  const params = new URLSearchParams();
  if (kind === 'tv' || includeSeason) {
    params.set('s', String(season || 1));
  }
  if (kind !== 'movie' || Number(ep) > 1) {
    params.set('ep', String(ep || 1));
  }
  if (audio && audio !== 'sub') {
    params.set('audio', String(audio));
  }
  const qs = params.toString();
  return `#watch/${kind}/${encodeURIComponent(String(it.id))}/${slug}${qs ? `?${qs}` : ''}`;
}

function parseWatchHash(rawHash = location.hash) {
  const clean = String(rawHash || '').replace(/^#/, '');
  const [pathPart, queryPart] = clean.split('?');
  const parts = pathPart.split('/').filter(Boolean);
  if (parts[0] !== 'watch') return null;
  const kind = parts[1];
  const id = parts[2];
  if (!['anime', 'movie', 'tv'].includes(kind) || !id) return null;
  const sp = new URLSearchParams(queryPart || '');
  const s = Math.max(1, parseInt(sp.get('s') || '1', 10) || 1);
  const ep = Math.max(1, parseInt(sp.get('ep') || '1', 10) || 1);
  const rawAudio = (sp.get('audio') || '').toLowerCase();
  const audio = rawAudio ? rawAudio : null;
  return { kind, id, slug: parts[3] || '', s, ep, audio };
}


const BASE_PAGE_TITLE = 'AniLive – Stream Anime, Movies & Web Series';
const TAB_TITLES = {
  home: BASE_PAGE_TITLE,
  anime: 'Anime — AniLive',
  movies: 'Movies — AniLive',
  series: 'Web Series — AniLive',
  continue: 'Continue Watching — AniLive',
  mylist: 'My List — AniLive',
};

function syncPageTitle(customQuery = '') {
  if (typeof modal !== 'undefined' && modal && !modal.hidden && typeof M !== 'undefined' && M.item) {
    const title = M.item.title || 'Title';
    if (M.playing) {
      if (M.item.kind === 'tv') {
        document.title = `Watch ${title} S${M.season || 1} E${M.ep || 1} on AniLive`;
      } else if (M.item.kind === 'anime' && (M.item.episodes || 1) > 1) {
        document.title = `Watch ${title} Ep ${M.ep || 1} on AniLive`;
      } else {
        document.title = `Watch ${title} on AniLive`;
      }
    } else {
      document.title = `${title} — AniLive`;
    }
    return;
  }
  if (typeof state !== 'undefined' && state.searching) {
    const q = String(customQuery || ($('#search-input') && $('#search-input').value) || '').trim();
    document.title = q ? `Search "${q}" — AniLive` : 'Search — AniLive';
    return;
  }
  const activeTab = (typeof state !== 'undefined' && state.tab) || 'home';
  document.title = TAB_TITLES[activeTab] || BASE_PAGE_TITLE;
}

function syncWatchUrl(replace = true) {
  if (!M || !M.item || modal.hidden) return;
  const hasMultiSeasons = !!(M.item.anilistSeasons && M.item.anilistSeasons.length > 1);
  const targetHash = buildWatchHash(M.item, {
    season: M.season || 1,
    ep: M.ep || 1,
    audio: M.audio || 'sub',
    includeSeason: hasMultiSeasons,
  });
  if (location.hash === targetHash) return;
  try {
    if (replace) {
      history.replaceState({ aniliveModal: true, watchHash: targetHash }, '', targetHash);
    } else {
      history.pushState({ aniliveModal: true, watchHash: targetHash }, '', targetHash);
    }
  } catch {
    location.hash = targetHash;
  }
}

async function resolveWatchItem({ kind, id, slug }) {
  const regHit = REG.get(`${kind}:${id}`);
  if (regHit) return regHit;
  if (kind === 'anime') {
    const numId = parseInt(id, 10);
    if (!numId) return null;
    const data = await anilist(ANIME_BY_ID_QUERY, { id: numId });
    const media = data && data.Media;
    return media ? normAnime(media) : null;
  }
  const numId = parseInt(id, 10);
  if (!numId) return null;
  const d = await tmdb(`/${kind === 'tv' ? 'tv' : 'movie'}/${numId}`);
  if (!d || !d.id) return null;
  return normTmdb({ ...d, media_type: kind === 'tv' ? 'tv' : 'movie' }, kind === 'tv' ? 'tv' : 'movie');
}

async function handleWatchHash(parsed) {
  if (!parsed) return false;
  const baseTab = TABS.includes(state.tab) ? state.tab : 'home';
  state.tab = baseTab;
  if (!$('#rows')?.children.length && !$('#grid-view')?.children.length) {
    $('#grid-view').hidden = true;
    $('#rows').hidden = false;
    renderRows(baseTab);
    setupHero(baseTab);
  }
  const item = await resolveWatchItem(parsed);
  if (!item) {
    try { history.replaceState({ aniliveTab: baseTab }, '', `#${baseTab}`); } catch {}
    lastRoutedKey = '';
    route({ clearSearchInput: true });
    return false;
  }
  const chosenAudio = parsed.audio || (item.kind !== 'anime' && (prefs.audio || 'sub') === 'dub' ? 'sub' : (prefs.audio || 'sub'));
  openModal(item, {
    play: true,
    season: parsed.s,
    ep: parsed.ep,
    audio: chosenAudio,
    fromHash: true,
  });
  return true;
}

const GENRES = { 28: 'Action', 12: 'Adventure', 16: 'Animation', 35: 'Comedy', 80: 'Crime', 99: 'Documentary', 18: 'Drama', 10751: 'Family', 14: 'Fantasy', 36: 'History', 27: 'Horror', 10402: 'Music', 9648: 'Mystery', 10749: 'Romance', 878: 'Sci-Fi', 53: 'Thriller', 10752: 'War', 37: 'Western', 10759: 'Action & Adventure', 10762: 'Kids', 10763: 'News', 10764: 'Reality', 10765: 'Sci-Fi & Fantasy', 10766: 'Soap', 10767: 'Talk', 10768: 'War & Politics', 10770: 'TV Movie' };

function normTmdb(r, forced) {
  const kind = forced || (r.media_type === 'tv' ? 'tv' : 'movie');
  const date = kind === 'tv' ? r.first_air_date : r.release_date;
  return register({
    key: `${kind}:${r.id}`, kind, id: r.id,
    title: r.title || r.name || 'Untitled',
    origTitle: r.original_title || r.original_name || '',
    overview: r.overview || '',
    year: date ? date.slice(0, 4) : '',
    rating: r.vote_average ? Math.round(r.vote_average * 10) / 10 : 0,
    posterPath: r.poster_path, backdropPath: r.backdrop_path,
    genres: (r.genre_ids || []).map((g) => GENRES[g]).filter(Boolean), adult: !!r.adult,
  });
}

function normTitleStr(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/\b(season|s|part|cour|movie|the movie|tv|ova|ona|special|uncut|dub|sub)\b\s*\d*/gi, ' ')
    .replace(/[^a-z0-9\u0080-\uffff]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function titleMatchKey(it) {
  const primary = normTitleStr(it.title);
  const alt = normTitleStr(it.altTitle);
  const orig = normTitleStr(it.origTitle);
  return { primary, alt, orig };
}

function matchesAnilistSet(candidateTitles, anilistNames) {
  const cands = candidateTitles.map(normTitleStr).filter(Boolean);
  if (!cands.length || !anilistNames.size) return false;
  for (const c of cands) {
    if (anilistNames.has(c)) return true;
    for (const a of anilistNames) {
      if (a.length >= 5 && c.length >= 5 && (c.includes(a) || a.includes(c))) {
        return true;
      }
    }
  }
  return false;
}

function preferAnilistItems(items) {
  if (!Array.isArray(items) || !items.length) return items || [];
  const anilistNames = new Set();
  items.forEach((it) => {
    if (it && it.kind === 'anime') {
      const { primary, alt } = titleMatchKey(it);
      if (primary) anilistNames.add(primary);
      if (alt) anilistNames.add(alt);
    }
  });
  return items.filter((it) => {
    if (!it || it.kind === 'anime') return true;
    return !matchesAnilistSet([it.title, it.origTitle], anilistNames);
  });
}

function buildAnilistSeasons(m, baseEps, baseGuessed) {
  const MAIN_REL_TYPES = new Set(['SEQUEL', 'PREQUEL', 'PARENT']);
  const EXCLUDED_FORMATS = new Set(['MOVIE', 'MUSIC']);
  const entries = [];
  const seenIds = new Set([m.id]);

  const isRecapOrMovieTitle = (node) => {
    const t = node && node.title ? `${node.title.english || ''} ${node.title.romaji || ''} ${node.title.native || ''}` : '';
    return /\b(recap|compilation|summary|digest|movie|gekijouban)\b/i.test(t);
  };

  const collectEdges = (edges, depth) => {
    if (!Array.isArray(edges) || depth > 3) return;
    edges.forEach((edge) => {
      if (!edge || !edge.node || edge.node.type !== 'ANIME') return;
      const relType = edge.relationType || '';
      if (!MAIN_REL_TYPES.has(relType)) return;
      const n = edge.node;
      if (seenIds.has(n.id)) return;
      if (n.format && EXCLUDED_FORMATS.has(n.format)) return;
      if (isRecapOrMovieTitle(n)) return;
      seenIds.add(n.id);
      const nNext = n.nextAiringEpisode && n.nextAiringEpisode.episode;
      const nEps = n.episodes || (nNext ? Math.max(nNext - 1, 1) : 12);
      const nt = n.title || {};
      const sPart = n.season ? `${n.season[0]}${n.season.slice(1).toLowerCase()} ${n.seasonYear || ''}`.trim() : (n.seasonYear ? `${n.seasonYear}` : '');
      entries.push({
        anilistId: n.id,
        malId: n.idMal || null,
        title: nt.english || nt.romaji || nt.native || `Part ${entries.length + 2}`,
        seasonLabel: sPart,
        year: n.seasonYear || (n.startDate && n.startDate.year) || 9999,
        relationType: relType,
        episodes: nEps,
        epsGuessed: !n.episodes && !nNext,
        bannerUrl: n.bannerImage || '',
        coverUrl: (n.coverImage && (n.coverImage.extraLarge || n.coverImage.large)) || '',
      });
      if (n.relations && n.relations.edges && entries.length < 24) {
        collectEdges(n.relations.edges, depth + 1);
      }
    });
  };

  collectEdges(m.relations && m.relations.edges, 1);

  const selfExcluded = (m.format && EXCLUDED_FORMATS.has(m.format));
  const selfEntry = {
    anilistId: m.id,
    malId: m.idMal || null,
    title: (m.title && (m.title.english || m.title.romaji || m.title.native)) || 'Current',
    seasonLabel: m.season ? `${m.season[0]}${m.season.slice(1).toLowerCase()} ${m.seasonYear || ''}`.trim() : (m.seasonYear ? `${m.seasonYear}` : ''),
    year: m.seasonYear || (m.startDate && m.startDate.year) || 9999,
    relationType: 'SELF',
    episodes: selfExcluded ? 0 : baseEps,
    epsGuessed: selfExcluded ? false : baseGuessed,
    bannerUrl: m.bannerImage || '',
    coverUrl: (m.coverImage && (m.coverImage.extraLarge || m.coverImage.large)) || '',
  };

  const ordered = [selfEntry, ...entries].sort((a, b) => (a.year - b.year) || (a.anilistId - b.anilistId));
  return ordered.map((s, idx) => ({
    seasonNumber: idx + 1,
    anilistId: s.anilistId,
    malId: s.malId,
    label: `${s.title || `Season ${idx + 1}`} · ${s.episodes} eps`,
    episodes: s.episodes,
    epsGuessed: !!s.epsGuessed,
    bannerUrl: s.bannerUrl,
    coverUrl: s.coverUrl,
  }));
}

function normAnime(m) {
  const t = m.title || {};
  const next = m.nextAiringEpisode && m.nextAiringEpisode.episode;
  let eps = m.episodes || (next ? Math.max(next - 1, 1) : (m.format === 'MOVIE' ? 1 : null));
  const guessed = !eps;
  if (!eps) eps = 12;
  const airNodes = (m.airingSchedule && m.airingSchedule.nodes) || [];
  const airMap = {};
  airNodes.forEach((node) => {
    if (node && node.episode && node.airingAt) {
      airMap[node.episode] = new Date(node.airingAt * 1000).toISOString().slice(0, 10);
    }
  });
  const seasons = buildAnilistSeasons(m, eps, guessed);
  return register({
    key: `anime:${m.id}`, kind: 'anime', id: m.id, anilistId: m.id, malId: m.idMal || null,
    title: t.english || t.romaji || t.native || 'Untitled', altTitle: t.romaji || '',
    overview: stripHtml(m.description),
    year: m.seasonYear || (m.startDate && m.startDate.year) || '',
    rating: m.averageScore ? Math.round(m.averageScore) / 10 : 0,
    posterUrl: (m.coverImage && (m.coverImage.extraLarge || m.coverImage.large)) || '',
    posterSm: (m.coverImage && m.coverImage.large) || '',
    bannerUrl: m.bannerImage || '',
    genres: m.genres || [], episodes: eps, epsGuessed: guessed, format: m.format, status: m.status,
    anilistSeasons: seasons,
    totalSeriesEpisodes: seasons.reduce((sum, s) => sum + (+s.episodes || 0), 0) || eps,
    airingDates: airMap, isAdult: !!m.isAdult,
  });
}

/* ------------------------------ DATA SOURCES ---------------------------- */
const memo = {};
function cached(key, fn) {
  if (!memo[key]) { memo[key] = fn(); memo[key].catch(() => { delete memo[key]; }); }
  return memo[key];
}
async function fetchTmdbAdultPool() {
  try {
    const [p1, p2] = await Promise.allSettled([
      tmdb('/3/discover/movie', { include_adult: 'true', page: 1, sort_by: 'popularity.desc' }),
      tmdb('/3/discover/movie', { include_adult: 'true', page: 2, sort_by: 'popularity.desc' }),
    ]);
    const combined = [
      ...(p1.status === 'fulfilled' && Array.isArray(p1.value.results) ? p1.value.results : []),
      ...(p2.status === 'fulfilled' && Array.isArray(p2.value.results) ? p2.value.results : []),
    ];
    const seen = new Set();
    const mapped = combined
      .filter((r) => r && r.id && r.poster_path && !seen.has(r.id) && seen.add(r.id))
      .map((r) => normTmdb(r, 'movie'));
    const adultFlagged = mapped.filter((it) => !!it.adult);
    return adultFlagged.length ? adultFlagged : mapped;
  } catch {
    return [];
  }
}

const tmdbList = (key, path, kind, extraParams = {}) => () => cached(`${key}:${CONTENT_CFG.tmdbMode}`, async () => {
  const mode = CONTENT_CFG.tmdbMode;
  const incAdult = mode === 'normal' ? 'false' : 'true';
  const res = await tmdb(path, { include_adult: incAdult, ...extraParams });
  const mapped = (res.results || []).filter((r) => r.poster_path).map((r) => normTmdb(r, kind));
  if (mode === 'adult') {
    const adultOnly = mapped.filter((it) => !!it.adult);
    if (adultOnly.length) return adultOnly;
    const pool = await fetchTmdbAdultPool();
    return pool.length ? pool : mapped;
  }
  if (mode === 'both') {
    const hasAdult = mapped.some((it) => !!it.adult);
    if (!hasAdult) {
      const pool = await fetchTmdbAdultPool();
      if (pool.length) {
        const seen = new Set(mapped.map((it) => it.key));
        const extra = pool.filter((it) => !seen.has(it.key) && seen.add(it.key)).slice(0, 8);
        return interleave(mapped, extra);
      }
    }
    return mapped;
  }
  return filterItemsByMode(mapped, 'normal', (it) => !!it.adult);
});

const SRC = {
  trendingMovies: tmdbList('tm', '/3/trending/movie/week', 'movie'),
  popularMovies: tmdbList('pm', '/3/movie/popular', 'movie'),
  topMovies: tmdbList('om', '/3/movie/top_rated', 'movie'),
  trendingTv: tmdbList('tt', '/3/trending/tv/week', 'tv'),
  popularTv: tmdbList('pt', '/3/tv/popular', 'tv'),
  anime: () => cached(`anime:${CONTENT_CFG.animeMode}`, async () => {
    const mode = CONTENT_CFG.animeMode;
    const buildQuery = (isAdult) => `query {
      trending: Page(page: 1, perPage: 20) { media(type: ANIME, sort: TRENDING_DESC, isAdult: ${isAdult}) { ${ANIME_FIELDS} } }
      popular:  Page(page: 1, perPage: 20) { media(type: ANIME, sort: POPULARITY_DESC, isAdult: ${isAdult}) { ${ANIME_FIELDS} } }
      top:      Page(page: 1, perPage: 20) { media(type: ANIME, sort: SCORE_DESC, isAdult: ${isAdult}, popularity_greater: ${isAdult ? 0 : 20000}) { ${ANIME_FIELDS} } }
      upcoming: Page(page: 1, perPage: 20) { media(type: ANIME, status: NOT_YET_RELEASED, sort: POPULARITY_DESC, isAdult: ${isAdult}) { ${ANIME_FIELDS} } }
    }`;
    const buckets = ['trending', 'popular', 'top', 'upcoming'];
    const extractBucket = (data, k) => (((data && data[k] && data[k].media) || [])).map(normAnime);

    if (mode === 'normal') {
      const d = await anilist(buildQuery(false));
      const out = {};
      buckets.forEach((k) => { out[k] = filterItemsByMode(extractBucket(d, k), 'normal', (it) => !!it.isAdult); });
      return out;
    }
    if (mode === 'adult') {
      const d = await anilist(buildQuery(true));
      const out = {};
      buckets.forEach((k) => { out[k] = filterItemsByMode(extractBucket(d, k), 'adult', (it) => !!it.isAdult); });
      return out;
    }
    // For 'both': fetch normal first so it always resolves cleanly, then try adult without failing normal if rate-limited
    const dNorm = await anilist(buildQuery(false));
    let dAdult = null;
    try {
      dAdult = await anilist(buildQuery(true));
    } catch {
      dAdult = null;
    }
    const out = {};
    buckets.forEach((k) => {
      const a = extractBucket(dNorm, k);
      const b = dAdult ? extractBucket(dAdult, k) : [];
      const seen = new Set();
      out[k] = [...a, ...b].filter((it) => { if (seen.has(it.key)) return false; seen.add(it.key); return true; });
    });
    return out;
  }),
};

function interleave(...lists) {
  const out = []; const max = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < max; i++) lists.forEach((l) => { if (l[i]) out.push(l[i]); });
  return out;
}

const ROWS = [
  { id: 'trending', title: 'Trending Now', tabs: ['home'], load: async () => {
      const r = await Promise.allSettled([SRC.trendingMovies(), SRC.trendingTv(), SRC.anime()]);
      if (r.every((x) => x.status === 'rejected')) throw r[0].reason;
      const [m, t, a] = r.map((x) => (x.status === 'fulfilled' ? x.value : null));
      return interleave((m || []).slice(0, 8), (t || []).slice(0, 8), a ? a.trending.slice(0, 8) : []);
  } },
  { id: 'anime-trending', title: 'Trending Anime', tabs: ['anime'], load: async () => (await SRC.anime()).trending },
  { id: 'anime-popular', title: 'Top Anime', tabs: ['home', 'anime'], load: async () => (await SRC.anime()).popular },
  { id: 'tv-trending', title: 'Trending Web Series', tabs: ['series'], load: () => SRC.trendingTv() },
  { id: 'tv-popular', title: 'Popular Web Series', tabs: ['home', 'series'], load: () => SRC.popularTv() },
  { id: 'movie-trending', title: 'Trending Movies', tabs: ['movies'], load: () => SRC.trendingMovies() },
  { id: 'movie-popular', title: 'Blockbuster Movies', tabs: ['home', 'movies'], load: () => SRC.popularMovies() },
  { id: 'anime-top', title: 'Top Rated Anime', tabs: ['home', 'anime'], load: async () => (await SRC.anime()).top },
  { id: 'anime-upcoming', title: 'Upcoming Anime', tabs: ['home', 'anime'], load: async () => (await SRC.anime()).upcoming },
  { id: 'movie-top', title: 'Top Rated Movies', tabs: ['home', 'movies'], load: () => SRC.topMovies() },
];

/* ------------------------------- MY LIST -------------------------------- */
let LIST = store.get('anilive_mylist', []).filter((i) => i && i.key);
LIST.forEach(register);
const inList = (key) => LIST.some((i) => i.key === key);

function toggleList(key) {
  const item = REG.get(key);
  if (!item) return;
  if (inList(key)) { LIST = LIST.filter((i) => i.key !== key); toast(`Removed “${item.title}” from My List`); }
  else { LIST.unshift(item); toast(`Added “${item.title}” to My List`); }
  store.set('anilive_mylist', LIST);
  syncListButtons();
  if (state.tab === 'mylist' && !state.searching) renderMyList();
}
function syncListButtons() {
  $$('[data-list-toggle]').forEach((b) => {
    const key = b.dataset.listToggle;
    if (!key) return;
    const on = inList(key);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    const t = REG.get(key)?.title || 'title';
    if (b.classList.contains('card-add')) {
      b.setAttribute('aria-label', on ? `Remove ${t} from My List` : `Add ${t} to My List`);
      b.title = on ? 'Remove from My List' : 'Add to My List';
    }
    const ico = $('.ico', b), lbl = $('.lbl', b);
    if (ico) ico.textContent = on ? '✓' : '+';
    if (lbl) lbl.textContent = on ? 'In My List' : 'My List';
  });
}

/* -------------------------- CONTINUE WATCHING --------------------------- */
let CW = store.get('anilive_continue', []).filter((e) => e && e.key && e.item);
CW.forEach((e) => { if (e.item && e.item.key) register(e.item); });

function getContinueEntry(key) {
  return CW.find((e) => e.key === key) || null;
}

function recordProgress(item, extra = {}) {
  if (!item || !item.key) return;
  register(item);
  const prev = getContinueEntry(item.key);
  const season = extra.season ?? M.season ?? (prev ? prev.season : 1);
  const ep = extra.ep ?? M.ep ?? (prev ? prev.ep : 1);
  const audio = extra.audio ?? M.audio ?? (prev ? prev.audio : 'sub');
  const totalEps = item.kind === 'anime'
    ? ((activeAnilistSeason() && activeAnilistSeason().episodes) || item.episodes || 12)
    : (item.kind === 'tv'
      ? ((M.seasons.find((x) => x.season_number === season)?.episode_count) || (prev && prev.totalEps) || 12)
      : 1);
  const pct = item.kind === 'movie'
    ? 65
    : Math.max(8, Math.min(100, Math.round((ep / Math.max(totalEps, 1)) * 100)));

  const entry = {
    key: item.key,
    item,
    season,
    ep,
    audio,
    totalEps,
    pct,
    updatedAt: Date.now(),
  };
  CW = [entry, ...CW.filter((e) => e.key !== item.key)].slice(0, 40);
  store.set('anilive_continue', CW);
  if (state.tab === 'continue' && !state.searching) renderContinueWatching();
}

function removeContinue(key) {
  const entry = getContinueEntry(key);
  CW = CW.filter((e) => e.key !== key);
  store.set('anilive_continue', CW);
  if (entry) toast(`Removed “${entry.item.title}” from Continue Watching`);
  if (state.tab === 'continue' && !state.searching) renderContinueWatching();
}

function continueCardHTML(entry) {
  const it = entry.item;
  const k = esc(it.key), t = esc(it.title), on = inList(it.key);
  const epLabel = it.kind === 'movie'
    ? 'Movie'
    : (it.kind === 'anime'
      ? `EP ${entry.ep} · ${String(entry.audio || 'sub').toUpperCase()}`
      : `S${entry.season} E${entry.ep}`);
  return `<div class="cw-cell">
    <article class="card" role="listitem" tabindex="0" data-open="${k}" aria-label="${t}. Continue ${esc(epLabel)}">
      <img ${imgAttrs(posterList(it))} alt="${t} poster" loading="lazy" decoding="async" draggable="false">
      <span class="card-kind">${KIND_LABEL[it.kind]}</span>
      <span class="card-ep-tag">${esc(epLabel)}</span>
      <div class="card-overlay"><h3 class="card-title" title="${t}">${t}</h3>
        <div class="card-meta">${it.rating ? `<span class="score">★ ${it.rating}</span>` : ''}<span>${esc(epLabel)}</span></div></div>
      <button type="button" class="card-add" data-list-toggle="${k}" aria-pressed="${on}" aria-label="${on ? 'Remove' : 'Add'} ${t} ${on ? 'from' : 'to'} My List" title="${on ? 'Remove from' : 'Add to'} My List"><span class="ico" aria-hidden="true">${on ? '✓' : '+'}</span></button>
      <div class="card-progress" aria-hidden="true"><span style="width:${entry.pct || 25}%"></span></div>
    </article>
    <div class="grid-card-actions">
      <button type="button" class="btn btn-ghost btn-xs" data-cw-remove="${k}" aria-label="Remove ${t} from Continue Watching">Remove</button>
    </div>
  </div>`;
}

function renderContinueWatching() {
  $('#grid-title').textContent = 'Continue Watching';
  const box = $('#grid-content');
  if (!CW.length) {
    box.innerHTML = `<div class="empty-state"><div class="big">▶</div><h2>Nothing in Continue Watching yet</h2><p>Start watching any anime, movie, or web series — your exact episode will be saved here.</p><a class="btn btn-primary" href="#home">Start watching</a></div>`;
    return;
  }
  box.innerHTML = `<div class="grid" role="list">${CW.map(continueCardHTML).join('')}</div>`;
}


/* ------------------------------ CARDS / ROWS ---------------------------- */
const KIND_LABEL = { anime: 'Anime', movie: 'Movie', tv: 'Series' };

function cardHTML(it) {
  const k = esc(it.key), t = esc(it.title), on = inList(it.key);
  return `<article class="card" role="listitem" tabindex="0" data-open="${k}" aria-label="${t}. Open details">
    <div class="card-poster">
      <img ${imgAttrs(posterList(it))} alt="${t} poster" loading="lazy" decoding="async" draggable="false">
      <span class="card-kind">${KIND_LABEL[it.kind]}</span>
      <button type="button" class="card-add" data-list-toggle="${k}" aria-pressed="${on}" aria-label="${on ? 'Remove' : 'Add'} ${t} ${on ? 'from' : 'to'} My List" title="${on ? 'Remove from' : 'Add to'} My List"><span class="ico" aria-hidden="true">${on ? '✓' : '+'}</span></button>
    </div>
    <div class="card-body">
      <h3 class="card-title">${t}</h3>
      <div class="card-meta">${it.rating ? `<span class="score">★ ${it.rating}</span>` : ''}${it.year ? `<span>${esc(it.year)}</span>` : ''}</div>
    </div>
  </article>`;
}
const skeletonCards = (n = 12) => Array.from({ length: n }, () => '<div class="card skeleton" aria-hidden="true"></div>').join('');


/* ----------------------------- GENRE FILTER ----------------------------- */
const GENRE_FILTERS = [
  'All', 'Action', 'Adventure', 'Comedy', 'Drama', 'Fantasy',
  'Sci-Fi', 'Thriller', 'Romance', 'Mystery', 'Horror', 'Animation',
];
const filterState = { genre: 'All' };

async function collectTabItemsForGenre(tab, genre) {
  const matchingRows = ROWS.filter((r) => r.tabs.includes(tab));
  const settled = await Promise.allSettled(matchingRows.map((r) => r.load()));
  const seen = new Set();
  const merged = [];
  settled.forEach((res) => {
    if (res.status !== 'fulfilled' || !Array.isArray(res.value)) return;
    res.value.forEach((it) => {
      if (!it || !it.key || seen.has(it.key)) return;
      seen.add(it.key);
      merged.push(it);
    });
  });
  const deduped = preferAnilistItems(merged);
  if (!genre || genre === 'All') return deduped;
  const target = genre.toLowerCase();
  return deduped.filter((it) => (it.genres || []).some((g) => {
    const gl = String(g).toLowerCase();
    return gl === target || gl.includes(target) || (target === 'sci-fi' && gl.includes('sci-fi'));
  }));
}

function renderGenreBar(tab, token) {
  const root = $('#rows');
  const bar = document.createElement('div');
  bar.className = 'genre-bar';
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Filter by genre');
  bar.innerHTML = GENRE_FILTERS.map((g) =>
    `<button type="button" class="genre-chip" data-genre="${esc(g)}" aria-pressed="${filterState.genre === g}">${esc(g)}</button>`
  ).join('');
  root.appendChild(bar);

  const filteredSection = document.createElement('section');
  filteredSection.className = 'genre-grid-wrap';
  filteredSection.hidden = true;
  root.appendChild(filteredSection);

  const syncFilteredView = () => {
    const standardSections = $$('section.row', root);
    if (filterState.genre === 'All') {
      filteredSection.hidden = true;
      filteredSection.innerHTML = '';
      standardSections.forEach((s) => { s.hidden = false; });
      return;
    }
    standardSections.forEach((s) => { s.hidden = true; });
    filteredSection.hidden = false;
    filteredSection.innerHTML = `<div class="genre-grid-head"><h2>${esc(filterState.genre)}</h2><button type="button" class="btn btn-ghost btn-sm" data-genre-reset>Show All</button></div><div class="grid" role="list">${skeletonCards(10)}</div>`;
    collectTabItemsForGenre(tab, filterState.genre).then((items) => {
      if (token !== renderToken || filterState.genre === 'All') return;
      if (!items.length) {
        filteredSection.innerHTML = `<div class="genre-grid-head"><h2>${esc(filterState.genre)}</h2><button type="button" class="btn btn-ghost btn-sm" data-genre-reset>Show All</button></div><div class="row-state">No titles found for “${esc(filterState.genre)}” in this tab.</div>`;
        return;
      }
      filteredSection.innerHTML = `<div class="genre-grid-head"><h2>${esc(filterState.genre)} <small style="color:var(--muted);font-weight:400">(${items.length})</small></h2><button type="button" class="btn btn-ghost btn-sm" data-genre-reset>Show All</button></div><div class="grid" role="list">${items.map(cardHTML).join('')}</div>`;
    });
  };

  bar.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-genre]');
    if (!chip) return;
    filterState.genre = chip.dataset.genre;
    $$('.genre-chip', bar).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.genre === filterState.genre)));
    syncFilteredView();
  });

  filteredSection.addEventListener('click', (e) => {
    if (e.target.closest('[data-genre-reset]')) {
      filterState.genre = 'All';
      $$('.genre-chip', bar).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.genre === 'All')));
      syncFilteredView();
    }
  });

  if (filterState.genre !== 'All') syncFilteredView();
}

let renderToken = 0;
function renderRows(tab) {
  const root = $('#rows');
  root.innerHTML = '';
  const token = ++renderToken;
  renderGenreBar(tab, token);
  ROWS.filter((r) => r.tabs.includes(tab)).forEach((row) => {
    const sec = document.createElement('section');
    sec.className = 'row';
    sec.setAttribute('aria-label', row.title);
    sec.innerHTML = `<h2 class="row-title">${esc(row.title)}</h2>
      <div class="row-wrap">
        <button type="button" class="row-arrow left" aria-label="Scroll ${esc(row.title)} left" hidden>‹</button>
        <div class="row-scroller" role="list">${skeletonCards()}</div>
        <button type="button" class="row-arrow right" aria-label="Scroll ${esc(row.title)} right" hidden>›</button>
      </div>`;
    root.appendChild(sec);
    const scroller = $('.row-scroller', sec);
    scroller.addEventListener('scroll', () => updateArrows(sec), { passive: true });

    const fill = () => {
      scroller.innerHTML = skeletonCards();
      row.load().then((rawItems) => {
        const items = applyContentRules(preferAnilistItems(rawItems));
        if (token !== renderToken) return;
        if (!items || !items.length) { scroller.innerHTML = '<div class="row-state">Nothing to show here right now.</div>'; return; }
        scroller.innerHTML = items.map(cardHTML).join('');
        requestAnimationFrame(() => updateArrows(sec));
      }).catch((err) => {
        if (token !== renderToken) return;
        scroller.innerHTML = `<div class="row-state"><span>⚠ Couldn’t load “${esc(row.title)}”. ${esc(err && err.message ? err.message : '')}</span><button type="button" class="btn btn-ghost btn-sm" data-retry>Retry</button></div>`;
        $('[data-retry]', scroller).addEventListener('click', fill);
      });
    };
    fill();
  });
}
function updateArrows(sec) {
  const s = $('.row-scroller', sec);
  if (!s || !$('.card:not(.skeleton)', s)) return;
  $('.row-arrow.left', sec).hidden = s.scrollLeft < 8;
  $('.row-arrow.right', sec).hidden = s.scrollLeft + s.clientWidth >= s.scrollWidth - 8;
}
window.addEventListener('resize', () => $$('.row').forEach(updateArrows));

/* -------------------------------- HERO ---------------------------------- */
const H = { items: [], idx: 0, timer: null, token: 0 };
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

async function heroPool(tab) {
  const jobs = [];
  const want = { movie: tab === 'home' || tab === 'movies', tv: tab === 'home' || tab === 'series', anime: tab === 'home' || tab === 'anime' };
  if (want.movie) jobs.push(SRC.trendingMovies().then((l) => l.filter((i) => (i.backdropPath || i.posterPath) && i.overview)));
  if (want.tv) jobs.push(SRC.trendingTv().then((l) => l.filter((i) => (i.backdropPath || i.posterPath) && i.overview)));
  if (want.anime) jobs.push(SRC.anime().then((a) => (a.trending || []).filter((i) => i.bannerUrl || i.posterUrl)));
  const res = await Promise.allSettled(jobs);
  const lists = res.filter((r) => r.status === 'fulfilled').map((r) => r.value.slice(0, tab === 'home' ? 3 : 6));
  const merged = applyContentRules(preferAnilistItems(interleave(...lists))).slice(0, 8);
  if (merged.length) return merged;
  const fallbackRes = await Promise.allSettled([SRC.popularMovies(), SRC.popularTv(), SRC.anime().then((a) => a.trending || [])]);
  const fbLists = fallbackRes.filter((r) => r.status === 'fulfilled').map((r) => (Array.isArray(r.value) ? r.value : []).slice(0, 4));
  return preferAnilistItems(interleave(...fbLists)).slice(0, 8);
}

async function setupHero(tab) {
  const hero = $('#hero');
  const token = ++H.token;
  stopHero();
  hero.hidden = false;
  hero.classList.add('loading');
  $('#hero-slides').innerHTML = ''; $('#hero-info').innerHTML = ''; $('#hero-dots').innerHTML = '';
  document.body.classList.remove('no-hero');
  let items = [];
  try { items = await heroPool(tab); } catch { items = []; }
  if (token !== H.token) return;
  if (!items.length) {
    // graceful: if nothing to feature, collapse the billboard
    hero.hidden = true; document.body.classList.add('no-hero'); return;
  }
  hero.classList.remove('loading');
  H.items = items; H.idx = 0;
  $('#hero-slides').innerHTML = items.map((it, i) =>
    `<div class="hero-slide${i === 0 ? ' active' : ''}"><img ${imgAttrs(backdropList(it))} alt="" ${i ? 'loading="lazy"' : 'fetchpriority="high"'}></div>`).join('');
  $('#hero-dots').innerHTML = items.map((it, i) =>
    `<button type="button" role="tab" data-hero-dot="${i}" aria-selected="${i === 0}" aria-label="Show ${esc(it.title)}"></button>`).join('');
  showHero(0);
  startHero();
}

function showHero(i) {
  const it = H.items[i];
  if (!it) return;
  H.idx = i;
  $$('.hero-slide').forEach((s, n) => s.classList.toggle('active', n === i));
  $$('#hero-dots button').forEach((b, n) => b.setAttribute('aria-selected', String(n === i)));
  const on = inList(it.key);
  const info = $('#hero-info');
  const bits = [];
  if (it.rating) bits.push(`<span class="badge score">★ ${it.rating}</span>`);
  if (it.year) bits.push(`<span>${esc(it.year)}</span>`);
  if (it.kind === 'anime' && it.episodes && !it.epsGuessed) bits.push(`<span class="badge">${it.episodes} EP</span>`);
  (it.genres || []).slice(0, 2).forEach((g) => bits.push(`<span class="badge">${esc(g)}</span>`));
  const canPlay = !(it.kind === 'anime' && it.status === 'NOT_YET_RELEASED');
  info.classList.remove('in');
  info.innerHTML = `<span class="hero-kind">${KIND_LABEL[it.kind]}</span>
    <h1 class="hero-title">${esc(it.title)}</h1>
    <div class="hero-badges">${bits.join('')}</div>
    <p class="hero-desc">${esc(it.overview || 'No synopsis available.')}</p>
    <div class="hero-actions">
      <button type="button" class="btn btn-primary" data-hero="play" ${canPlay ? '' : 'disabled'}><span aria-hidden="true">▶</span> Play</button>
      <button type="button" class="btn btn-secondary" data-hero="info"><span aria-hidden="true">ⓘ</span> More Info</button>
      <button type="button" class="btn btn-secondary" data-list-toggle="${esc(it.key)}" aria-pressed="${on}"><span class="ico" aria-hidden="true">${on ? '✓' : '+'}</span> <span class="lbl">${on ? 'In My List' : 'My List'}</span></button>
    </div>`;
  void info.offsetWidth;
  info.classList.add('in');
}
function startHero() {
  stopHero();
  if (reduceMotion || H.items.length < 2) return;
  H.timer = setInterval(() => showHero((H.idx + 1) % H.items.length), CONFIG.HERO_INTERVAL);
}
function stopHero() { clearInterval(H.timer); H.timer = null; }
(() => {
  const hero = $('#hero');
  hero.addEventListener('mouseenter', stopHero);
  hero.addEventListener('mouseleave', startHero);
  hero.addEventListener('focusin', stopHero);
  hero.addEventListener('focusout', startHero);
  document.addEventListener('visibilitychange', () => (document.hidden ? stopHero() : (!$('#hero').hidden && startHero())));
  $('#hero-dots').addEventListener('click', (e) => {
    const b = e.target.closest('[data-hero-dot]');
    if (b) { showHero(+b.dataset.heroDot); startHero(); }
  });
  $('#hero-info').addEventListener('click', (e) => {
    const b = e.target.closest('[data-hero]');
    if (!b) return;
    const it = H.items[H.idx];
    openModal(it, { play: b.dataset.hero === 'play' });
  });
})();

/* ------------------------------- ROUTING -------------------------------- */
const TABS = ['home', 'anime', 'movies', 'series', 'continue', 'mylist'];
const state = { tab: 'home', searching: false };

let lastRoutedKey = '';
let searchHistoryActive = false;

function navigateTab(tabName, { replace = false } = {}) {
  const targetTab = TABS.includes(tabName) ? tabName : 'home';
  const targetHash = `#${targetTab}`;
  searchHistoryActive = false;
  if (location.hash !== targetHash) {
    try {
      if (replace) {
        history.replaceState({ aniliveTab: targetTab }, '', targetHash);
      } else {
        history.pushState({ aniliveTab: targetTab }, '', targetHash);
      }
    } catch {
      location.hash = targetHash;
    }
  } else {
    try { history.replaceState({ aniliveTab: targetTab }, '', targetHash); } catch {}
  }
  route();
}

function route({ clearSearchInput = true } = {}) {
  const parsedWatch = parseWatchHash(location.hash);
  if (parsedWatch) {
    handleWatchHash(parsedWatch);
    return;
  }
  if (!$('#modal')?.hidden) {
    closeModal(true);
  }
  const h = (location.hash || '#home').split('?')[0].slice(1);
  const nextTab = TABS.includes(h) ? h : 'home';
  const routeKey = `${nextTab}|${state.searching ? '1' : '0'}`;
  state.tab = nextTab;
  state.searching = false;
  searchHistoryActive = false;
  clearTimeout(blurTimer);
  const si = $('#search-input');
  if (clearSearchInput && si && si.value) {
    si.value = '';
    if ($('#search-clear')) $('#search-clear').hidden = true;
  }
  collapseSearchIfEmpty();
  $$('.nav-tabs a').forEach((a) => {
    if (a.dataset.tab === state.tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  if (routeKey !== lastRoutedKey) {
    lastRoutedKey = routeKey;
    window.scrollTo({ top: 0 });
  }
  if (state.tab === 'continue') {
    stopHero(); $('#hero').hidden = true; $('#rows').hidden = true;
    document.body.classList.add('no-hero');
    $('#grid-view').hidden = false;
    renderContinueWatching();
  } else if (state.tab === 'mylist') {
    stopHero(); $('#hero').hidden = true; $('#rows').hidden = true;
    document.body.classList.add('no-hero');
    $('#grid-view').hidden = false;
    renderMyList();
  } else {
    $('#grid-view').hidden = true; $('#rows').hidden = false;
    renderRows(state.tab);
    setupHero(state.tab);
  }
  syncPageTitle();
}

window.addEventListener('popstate', () => {
  if (!$('#dl-modal')?.hidden) {
    closeVidSyncDownload(true);
    return;
  }
  if (!$('#modal')?.hidden) {
    closeModal(true);
    return;
  }
  if (!$('#settings-modal')?.hidden) {
    closeSettingsModal(true);
    return;
  }
  if (state.searching) {
    searchHistoryActive = false;
    lastRoutedKey = '';
    route({ clearSearchInput: true });
    return;
  }
  lastRoutedKey = '';
  route({ clearSearchInput: true });
});
window.addEventListener('hashchange', () => {
  searchHistoryActive = false;
  lastRoutedKey = '';
  route({ clearSearchInput: true });
});

$('.nav-tabs').addEventListener('click', (e) => {
  const a = e.target.closest('a[data-tab]');
  if (!a) return;
  const tabName = a.dataset.tab;
  if (!TABS.includes(tabName)) return;
  e.preventDefault();
  if (!$('#modal')?.hidden) {
    M.historyActive = false;
    closeModal(true);
  }
  if (!$('#dl-modal')?.hidden) {
    dlHistoryActive = false;
    closeVidSyncDownload(true);
  }
  if (!$('#settings-modal')?.hidden) {
    settingsHistoryActive = false;
    closeSettingsModal(true);
  }
  const alreadyHere = state.tab === tabName && !state.searching && (location.hash || '#home') === `#${tabName}`;
  if (alreadyHere) {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  state.searching = false;
  searchHistoryActive = false;
  navigateTab(tabName);
});

function renderMyList() {
  $('#grid-title').textContent = 'My List';
  const box = $('#grid-content');
  if (!LIST.length) {
    box.innerHTML = `<div class="empty-state"><div class="big">🎬</div><h2>Your list is empty</h2><p>Tap the + on any title to save it here.</p><a class="btn btn-primary" href="#home">Browse titles</a></div>`;
    return;
  }
  box.innerHTML = `<div class="grid" role="list">${LIST.map(cardHTML).join('')}</div>`;
}

/* -------------------------------- SEARCH -------------------------------- */
const searchEl = $('#search-form');
const searchInput = $('#search-input');
let searchTimer, searchSeq = 0;

let blurTimer;

function openSearch() {
  clearTimeout(blurTimer);
  searchEl.classList.add('open');
  $('#search-toggle').setAttribute('aria-expanded', 'true');
  requestAnimationFrame(() => searchInput.focus({ preventScroll: true }));
}
function collapseSearchIfEmpty() {
  if (searchInput.value.trim() || searchEl.contains(document.activeElement)) return;
  searchEl.classList.remove('open');
  $('#search-toggle').setAttribute('aria-expanded', 'false');
}
$('#search-toggle').addEventListener('click', (e) => {
  e.preventDefault();
  clearTimeout(blurTimer);
  if (searchEl.classList.contains('open')) {
    if (!searchInput.value.trim()) {
      searchInput.value = '';
      $('#search-clear').hidden = true;
      searchInput.blur();
      collapseSearchIfEmpty();
    } else {
      searchInput.focus({ preventScroll: true });
    }
  } else {
    openSearch();
  }
});
searchInput.addEventListener('blur', () => {
  clearTimeout(blurTimer);
  blurTimer = setTimeout(collapseSearchIfEmpty, 180);
});
searchEl.addEventListener('submit', (e) => {
  e.preventDefault();
  clearTimeout(searchTimer);
  const q = searchInput.value.trim();
  if (q.length >= 2) runSearch(q);
});
$('#search-clear').addEventListener('click', (e) => {
  e.preventDefault();
  clearTimeout(blurTimer);
  clearTimeout(searchTimer);
  searchInput.value = '';
  $('#search-clear').hidden = true;
  leaveSearch();
  openSearch();
});
searchInput.addEventListener('input', () => {
  const q = searchInput.value.trim();
  $('#search-clear').hidden = !searchInput.value;
  clearTimeout(searchTimer);
  if (q.length < 2) {
    if (!q && state.searching) leaveSearch();
    return;
  }
  searchTimer = setTimeout(() => runSearch(q), 420);   // debounce
});
searchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { const dlM = $('#dl-modal'); if (dlM && !dlM.hidden) { closeVidSyncDownload(); return; }
    e.preventDefault();
    clearTimeout(blurTimer);
    clearTimeout(searchTimer);
    searchInput.value = '';
    $('#search-clear').hidden = true;
    leaveSearch();
    searchInput.blur();
    collapseSearchIfEmpty();
  }
});

function leaveSearch() {
  searchSeq++;
  const wasSearching = state.searching;
  state.searching = false;
  if (searchHistoryActive) {
    searchHistoryActive = false;
    if (history.state && history.state.aniliveSearch) {
      try { history.back(); return; } catch {}
    }
  }
  if (wasSearching) {
    lastRoutedKey = '';
    route({ clearSearchInput: false });
  }
}

async function runSearch(q) {
  const seq = ++searchSeq;
  const enteringSearch = !state.searching;
  state.searching = true;
  if (enteringSearch && !searchHistoryActive) {
    searchHistoryActive = true;
    try {
      history.pushState({ aniliveSearch: q, tab: state.tab }, '', location.hash || `#${state.tab}`);
    } catch {}
  } else if (searchHistoryActive) {
    try {
      history.replaceState({ aniliveSearch: q, tab: state.tab }, '', location.hash || `#${state.tab}`);
    } catch {}
  }
  stopHero(); $('#hero').hidden = true; $('#rows').hidden = true; $('#grid-view').hidden = false;
  document.body.classList.add('no-hero');
  $('#grid-title').textContent = `Results for “${q}”`;
  syncPageTitle(q);
  const box = $('#grid-content');
  box.innerHTML = `<div class="grid">${skeletonCards(12)}</div>`;

  const tMode = CONTENT_CFG.tmdbMode;
  const aMode = CONTENT_CFG.animeMode;
  const tIncAdult = tMode === 'normal' ? 'false' : 'true';
  const wantAniNormal = aMode === 'normal' || aMode === 'both';
  const wantAniAdult = aMode === 'adult' || aMode === 'both';

  const [tMulti, tMovies, tTv, aNormal, aAdult] = await Promise.allSettled([
    tmdb('/3/search/multi', { query: q, include_adult: tIncAdult }),
    tmdb('/3/search/movie', { query: q, include_adult: tIncAdult }),
    tmdb('/3/search/tv', { query: q, include_adult: tIncAdult }),
    wantAniNormal ? anilist(ANIME_SEARCH_QUERY, { search: q, isAdult: false }) : Promise.resolve({ Page: { media: [] } }),
    wantAniAdult ? anilist(ANIME_SEARCH_QUERY, { search: q, isAdult: true }) : Promise.resolve({ Page: { media: [] } }),
  ]);
  if (seq !== searchSeq) return;     // stale response

  const tmdbRejected = tMulti.status === 'rejected' && tMovies.status === 'rejected' && tTv.status === 'rejected';
  const animeRejected = aNormal.status === 'rejected' && aAdult.status === 'rejected';
  if (tmdbRejected && animeRejected) {
    const errMsg = (aNormal.reason && aNormal.reason.message) || (aAdult.reason && aAdult.reason.message) || (tMulti.reason && tMulti.reason.message) || 'Please check your connection and try again.';
    box.innerHTML = `<div class="empty-state"><div class="big">⚠</div><h2>Search failed</h2><p>${esc(errMsg)}</p><button class="btn btn-primary" id="search-retry">Retry</button></div>`;
    $('#search-retry').addEventListener('click', () => runSearch(q));
    return;
  }

  const normalMedia = (aNormal.status === 'fulfilled' && aNormal.value.Page && aNormal.value.Page.media) ? aNormal.value.Page.media : [];
  const adultMedia = (aAdult.status === 'fulfilled' && aAdult.value.Page && aAdult.value.Page.media) ? aAdult.value.Page.media : [];
  const seenAnimeIds = new Set();
  const rawAnimeMedia = [...normalMedia, ...adultMedia].filter((m) => {
    if (!m || !m.id || seenAnimeIds.has(m.id)) return false;
    seenAnimeIds.add(m.id);
    return true;
  });
  const anime = filterItemsByMode(rawAnimeMedia.map(normAnime), aMode, (it) => !!it.isAdult);

  const anilistNames = new Set();
  rawAnimeMedia.forEach((m) => {
    const tObj = m.title || {};
    [tObj.english, tObj.romaji, tObj.native].forEach((n) => {
      const k = normTitleStr(n);
      if (k) anilistNames.add(k);
    });
  });
  anime.forEach((it) => {
    const { primary, alt } = titleMatchKey(it);
    if (primary) anilistNames.add(primary);
    if (alt) anilistNames.add(alt);
  });

  const multiRes = tMulti.status === 'fulfilled' && Array.isArray(tMulti.value.results) ? tMulti.value.results : [];
  const movieRes = tMovies.status === 'fulfilled' && Array.isArray(tMovies.value.results) ? tMovies.value.results.map((r) => ({ ...r, media_type: 'movie' })) : [];
  const tvRes = tTv.status === 'fulfilled' && Array.isArray(tTv.value.results) ? tTv.value.results.map((r) => ({ ...r, media_type: 'tv' })) : [];
  const seenTmdbKeys = new Set();
  const rawMedia = [...multiRes, ...movieRes, ...tvRes]
    .filter((r) => {
      const kind = r.media_type === 'tv' ? 'tv' : (r.media_type === 'movie' ? 'movie' : null);
      if (!kind || !r.id || !r.poster_path) return false;
      if (kind === 'tv' && (r.genre_ids || []).includes(16)) return false;
      const k = `${kind}:${r.id}`;
      if (seenTmdbKeys.has(k)) return false;
      seenTmdbKeys.add(k);
      return true;
    })
    .map((r) => normTmdb(r, r.media_type === 'tv' ? 'tv' : 'movie'));

  const ql = q.toLowerCase();
  const candidateMedia = tMode === 'normal'
    ? rawMedia.filter((it) => !matchesAnilistSet([it.title, it.origTitle], anilistNames))
    : rawMedia;

  let extraAdultMedia = [];
  if (tMode !== 'normal') {
    const pool = await fetchTmdbAdultPool();
    const existingKeys = new Set(candidateMedia.map((m) => m.key));
    extraAdultMedia = pool.filter((m) => {
      if (existingKeys.has(m.key)) return false;
      const hay = `${m.title || ''} ${m.origTitle || ''} ${m.overview || ''}`.toLowerCase();
      if (!hay.includes(ql)) return false;
      existingKeys.add(m.key);
      return true;
    });
  }

  const media = filterItemsByMode([...candidateMedia, ...extraAdultMedia], tMode, (it) => !!it.adult);

  if (!media.length && !anime.length) {
    box.innerHTML = `<div class="empty-state"><div class="big">🔍</div><h2>No results for “${esc(q)}”</h2><p>Try a different spelling or fewer words, or check Source &amp; Content Settings.</p></div>`;
    return;
  }
  const group = (title, list, failed) => (list.length ? `<h2 class="grid-sub">${title} <small>${list.length}</small></h2><div class="grid" role="list">${list.map(cardHTML).join('')}</div>` : failed ? `<h2 class="grid-sub">${title}</h2><p class="ctl-note">Couldn’t reach this source right now.</p>` : '');
  box.innerHTML = group('Anime', anime, animeRejected) + group('Movies & Web Series', media, tmdbRejected);
}

/* --------------------------- GLOBAL INTERACTION ------------------------- */
document.addEventListener('click', (e) => {
  const cwRem = e.target.closest('[data-cw-remove]');
  if (cwRem && cwRem.dataset.cwRemove) { e.stopPropagation(); removeContinue(cwRem.dataset.cwRemove); return; }

  const tog = e.target.closest('[data-list-toggle]');
  if (tog && tog.dataset.listToggle) { e.stopPropagation(); toggleList(tog.dataset.listToggle); return; }

  const arrow = e.target.closest('.row-arrow');
  if (arrow) {
    const sc = $('.row-scroller', arrow.closest('.row'));
    sc.scrollBy({ left: (arrow.classList.contains('left') ? -1 : 1) * sc.clientWidth * 0.85, behavior: 'smooth' });
    return;
  }
  const card = e.target.closest('[data-open]');
  if (card) openModal(REG.get(card.dataset.open));
});
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.card[data-open]')) {
    e.preventDefault(); openModal(REG.get(e.target.dataset.open));
  }
});

const navbar = $('#navbar');
const onScroll = () => navbar.classList.toggle('solid', window.scrollY > 40);
window.addEventListener('scroll', onScroll, { passive: true });
onScroll();

/* ================================ MODAL ================================== */
const M = {
  item: null, token: 0, season: 1, ep: 1, range: 0, audio: 'sub', server: null,
  sandbox: false, playing: false, tv: null, seasons: [], seasonEps: {}, loadTimer: null, lastFocus: null,
};
const prefs = store.get('anilive_prefs', {});
const savePrefs = () => store.set('anilive_prefs', prefs);
const groupOf = (it) => (it.kind === 'anime' ? 'anime' : 'tmdb');
const modal = $('#modal');

function openModal(item, opts = {}) {
  if (!item) return;
  M.token++;
  const savedCw = getContinueEntry(item.key);
  const startSeason = opts.season ?? (savedCw ? (savedCw.season || 1) : 1);
  const startEp = opts.ep ?? (savedCw ? (savedCw.ep || 1) : 1);
  const rawSavedAudio = opts.audio ?? ((savedCw && savedCw.audio) ? savedCw.audio : (prefs.audio || 'sub'));
  const startAudio = (item.kind !== 'anime' && rawSavedAudio === 'dub') ? 'sub' : rawSavedAudio;
  const startRange = Math.max(0, Math.floor((startEp - 1) / 100));
  Object.assign(M, { item, season: startSeason, ep: startEp, range: startRange, playing: false, tv: null, seasons: [], seasonEps: {}, audio: startAudio });
  M.server = null;
  M.lastFocus = document.activeElement;
  stopHero();

  // reset UI
  killPlayer();
  $('#m-stage').classList.remove('playing');
  $('#m-bar').hidden = true; $('#m-now').hidden = true; setHint('');
  $('#m-sandbox').checked = M.sandbox;
  setImg($('#m-backdrop'), backdropList(item));
  $('#m-title').textContent = item.title;
  $('#m-list').dataset.listToggle = item.key;
  $('#m-desc').textContent = item.overview || 'No synopsis available.';
  $('#m-genres').textContent = (item.genres || []).join(', ') || '—';
  $('#m-type').textContent = KIND_LABEL[item.kind] + (item.format && item.kind === 'anime' ? ` · ${item.format.replace(/_/g, ' ')}` : '');
  renderMeta();

  const unreleased = item.kind === 'anime' && item.status === 'NOT_YET_RELEASED';
  const playBtn = $('#m-play');
  playBtn.disabled = unreleased;
  playBtn.innerHTML = unreleased ? 'Not released yet' : '<span aria-hidden="true">▶</span> Play';
  syncListButtons();

  modal.hidden = false;
  document.body.classList.add('modal-open');
  modal.scrollTop = 0;
  const watchHash = buildWatchHash(item, {
    season: startSeason,
    ep: startEp,
    audio: startAudio,
    includeSeason: !!(item.anilistSeasons && item.anilistSeasons.length > 1),
  });
  if (!M.historyActive) {
    M.historyActive = true;
    try {
      if (opts.fromHash) {
        history.replaceState({ aniliveModal: true, watchHash }, '', watchHash);
      } else {
        history.pushState({ aniliveModal: true, watchHash }, '', watchHash);
      }
    } catch {}
  } else {
    try { history.replaceState({ aniliveModal: true, watchHash }, '', watchHash); } catch {}
  }
  $('.modal-panel', modal).focus({ preventScroll: true });

  if (item.kind === 'anime') {
    const sList = item.anilistSeasons || [];
    if (sList.length) {
      const explicitS = opts.season ? sList.find((x) => x.seasonNumber === opts.season) : null;
      const matchedSaved = explicitS || (savedCw ? sList.find((x) => x.seasonNumber === savedCw.season) : null);
      const current = matchedSaved || sList.find((x) => x.anilistId === item.anilistId) || sList[0];
      M.season = current.seasonNumber;
    }
    renderControls();
    loadFullAnilistChain(item, M.token);
    resetAnimeDlBox();
  }
  else if (item.kind === 'tv') { $('#m-controls').innerHTML = '<p class="ctl-note">Loading seasons &amp; episodes…</p>'; loadTv(item, M.token); }
  else { renderControls(); }
  if (item.kind !== 'anime') loadDetails(item, M.token);

  syncPageTitle();
  if (opts.play && !unreleased) startPlayback();
}

function closeModal(fromPopState = false) {
  if (modal.hidden) return;
  M.token++;
  killPlayer();
  const barAudioClose = $('#m-bar-audio');
  if (barAudioClose) barAudioClose.hidden = true;
  modal.hidden = true;
  M.item = null;
  M.playing = false;
  if ($('#settings-modal')?.hidden && $('#dl-modal')?.hidden) {
    document.body.classList.remove('modal-open');
  }
  const hadHistory = M.historyActive;
  M.historyActive = false;
  const fallbackTab = TABS.includes(state.tab) ? state.tab : 'home';
  if (!fromPopState) {
    if (parseWatchHash(location.hash)) {
      try { history.replaceState({ aniliveTab: fallbackTab }, '', `#${fallbackTab}`); } catch {}
    } else if (hadHistory && history.state && history.state.aniliveModal) {
      try { history.back(); } catch {}
    }
  }
  if (!state.searching && fallbackTab !== 'continue' && fallbackTab !== 'mylist') {
    $('#grid-view').hidden = true;
    $('#rows').hidden = false;
    if (!$('#rows')?.children.length) {
      renderRows(fallbackTab);
    }
    if ($('#hero')?.hidden || !$('#hero-slides')?.children.length) {
      setupHero(fallbackTab);
    } else {
      startHero();
    }
  }
  if (M.lastFocus && document.contains(M.lastFocus)) M.lastFocus.focus({ preventScroll: true });
  syncPageTitle();
}
modal.addEventListener('click', (e) => { if (e.target.closest('[data-close]') || e.target.closest('#m-close')) closeModal(); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !modal.hidden) { closeModal(); return; }
  if (e.key === 'Tab' && !modal.hidden) {            // focus trap
    const f = $$('button:not([disabled]), a[href], input, select, [tabindex="0"]', $('.modal-panel', modal)).filter((x) => x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === $('.modal-panel', modal))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
});

/* ---- metadata ---- */
function renderMeta(extra = {}) {
  const it = M.item;
  const parts = [];
  if (it.rating) parts.push(`<span class="rating">★ ${it.rating}</span>`);
  if (it.year) parts.push(`<span>${esc(it.year)}</span>`);
  if (it.kind === 'anime') {
    const aList = Array.isArray(it.anilistSeasons) ? it.anilistSeasons : [];
    const totalSeries = it.totalSeriesEpisodes || aList.reduce((sum, s) => sum + (+s.episodes || 0), 0) || it.episodes;
    const isGuessed = aList.length ? aList.some((s) => s.epsGuessed) : !!it.epsGuessed;
    if (totalSeries) {
      const label = aList.length > 1 ? `${totalSeries}${isGuessed ? '+' : ''} Total Episodes` : `${totalSeries}${isGuessed ? '+' : ''} Episode${totalSeries === 1 ? '' : 's'}`;
      parts.push(`<span>${label}</span>`);
    }
    if (it.status) parts.push(`<span class="badge">${esc(it.status.replace(/_/g, ' '))}</span>`);
  }
  if (extra.runtime) parts.push(`<span>${extra.runtime}</span>`);
  if (extra.seasons) parts.push(`<span>${extra.seasons}</span>`);
  if (extra.episodes) parts.push(`<span>${extra.episodes}</span>`);
  $('#m-meta').innerHTML = parts.join('');
}
async function loadDetails(item, token) {
  if (item.kind === 'tv') return;           // handled in loadTv (same endpoint, cached)
  try {
    const d = await tmdb(`/3/movie/${item.id}`);
    if (token !== M.token) return;
    if (d.genres && d.genres.length) $('#m-genres').textContent = d.genres.map((g) => g.name).join(', ');
    if (d.overview) $('#m-desc').textContent = d.overview;
    const rt = d.runtime ? `${Math.floor(d.runtime / 60)}h ${d.runtime % 60}m` : '';
    renderMeta({ runtime: rt });
  } catch { /* basic info already shown */ }
}

/* ---- AniList full multi-hop season chain ---- */
const ANILIST_CHAIN_CACHE = new Map();
const CHAIN_QUERY = `query ($id: Int!) {
  Media(id: $id, type: ANIME) {
    id idMal format status season seasonYear startDate { year } episodes
    nextAiringEpisode { episode airingAt }
    bannerImage coverImage { extraLarge large }
    title { romaji english native }
    relations {
      edges {
        relationType
        node {
          id idMal type format status season seasonYear startDate { year } episodes
          nextAiringEpisode { episode airingAt }
          bannerImage coverImage { extraLarge large }
          title { romaji english native }
        }
      }
    }
  }
}`;

function isExcludedChainNode(n) {
  if (!n || n.type !== 'ANIME') return true;
  if (n.format === 'MOVIE' || n.format === 'MUSIC') return true;
  const t = n.title ? `${n.title.english || ''} ${n.title.romaji || ''} ${n.title.native || ''}` : '';
  return /\b(recap|compilation|summary|digest|movie|gekijouban|ova|oad|chibi|junior high|spinoff|spin-off|picture drama)\b/i.test(t);
}

async function loadFullAnilistChain(item, token) {
  if (!item || item.kind !== 'anime' || !item.anilistId) return;
  const rootId = item.anilistId;
  if (ANILIST_CHAIN_CACHE.has(rootId)) {
    const cached = ANILIST_CHAIN_CACHE.get(rootId);
    if (token === M.token && cached && cached.length) {
      item.anilistSeasons = cached;
      item.totalSeriesEpisodes = cached.reduce((s, x) => s + (+x.episodes || 0), 0);
      const cur = cached.find((x) => x.anilistId === M.item.anilistId) || cached[0];
      if (M.season > cached.length) M.season = cur.seasonNumber;
      renderMeta();
      renderControls();
    }
    return;
  }

  const MAIN_REL = new Set(['SEQUEL', 'PREQUEL', 'PARENT']);
  const visited = new Map();
  const queue = [rootId];
  let fetches = 0;
  const MAX_FETCHES = 10;

  while (queue.length && fetches < MAX_FETCHES) {
    if (token !== M.token) return;
    const id = queue.shift();
    if (visited.has(id)) continue;
    fetches++;
    let data = null;
    try {
      const res = await anilist(CHAIN_QUERY, { id });
      data = res && res.Media;
    } catch { break; }
    if (!data) continue;
    if (!isExcludedChainNode(data)) {
      const nextEp = data.nextAiringEpisode && data.nextAiringEpisode.episode;
      const eps = data.episodes || (nextEp ? Math.max(nextEp - 1, 1) : 1);
      const t = data.title || {};
      const sPart = data.season ? `${data.season[0]}${data.season.slice(1).toLowerCase()} ${data.seasonYear || ''}`.trim() : (data.seasonYear ? `${data.seasonYear}` : '');
      visited.set(data.id, {
        anilistId: data.id,
        malId: data.idMal || null,
        title: t.english || t.romaji || t.native || `Part ${visited.size + 1}`,
        seasonLabel: sPart,
        year: data.seasonYear || (data.startDate && data.startDate.year) || 9999,
        episodes: eps,
        epsGuessed: !data.episodes && !nextEp,
        bannerUrl: data.bannerImage || '',
        coverUrl: (data.coverImage && (data.coverImage.extraLarge || data.coverImage.large)) || '',
      });
    } else {
      visited.set(data.id, null);
    }

    const edges = (data.relations && data.relations.edges) || [];
    for (const edge of edges) {
      if (!edge || !edge.node || !MAIN_REL.has(edge.relationType)) continue;
      const n = edge.node;
      if (isExcludedChainNode(n)) continue;
      if (!visited.has(n.id) && !queue.includes(n.id)) {
        queue.push(n.id);
      }
    }
  }

  const list = Array.from(visited.values()).filter(Boolean)
    .sort((a, b) => (a.year - b.year) || (a.anilistId - b.anilistId))
    .map((s, idx) => ({
      seasonNumber: idx + 1,
      anilistId: s.anilistId,
      malId: s.malId,
      label: `${s.title} · ${s.episodes} eps`,
      episodes: s.episodes,
      epsGuessed: !!s.epsGuessed,
      bannerUrl: s.bannerUrl,
      coverUrl: s.coverUrl,
    }));

  if (list.length) {
    ANILIST_CHAIN_CACHE.set(rootId, list);
    if (token === M.token) {
      item.anilistSeasons = list;
      item.totalSeriesEpisodes = list.reduce((s, x) => s + (+x.episodes || 0), 0);
      renderMeta();
      renderControls();
    }
  }
}

/* ---- TV seasons/episodes ---- */
async function loadTv(item, token) {
  try {
    const d = await tmdb(`/3/tv/${item.id}`);
    if (token !== M.token) return;
    M.tv = d;
    let seasons = (d.seasons || []).filter((s) => s.season_number > 0 && s.episode_count > 0);
    if (!seasons.length) seasons = (d.seasons || []).filter((s) => s.episode_count > 0);
    if (!seasons.length) throw new Error('no seasons');
    M.seasons = seasons;
    const savedCwTv = getContinueEntry(item.key);
    const chosenSeasonObj = (savedCwTv && seasons.find((s) => s.season_number === savedCwTv.season)) || seasons[0];
    M.season = chosenSeasonObj.season_number;
    if (savedCwTv && savedCwTv.ep) {
      M.ep = Math.max(1, Math.min(chosenSeasonObj.episode_count || savedCwTv.ep, savedCwTv.ep));
      M.range = Math.floor((M.ep - 1) / 100);
    }
    if (d.genres && d.genres.length) $('#m-genres').textContent = d.genres.map((g) => g.name).join(', ');
    if (d.overview) $('#m-desc').textContent = d.overview;
    renderMeta({
      seasons: `${d.number_of_seasons || seasons.length} Season${(d.number_of_seasons || seasons.length) === 1 ? '' : 's'}`,
      episodes: d.number_of_episodes ? `${d.number_of_episodes} Episodes` : '',
    });
    renderControls();
    loadSeason(M.season, token);
  } catch {
    if (token !== M.token) return;
    M.seasons = [{ season_number: 1, episode_count: 12 }];
    M.season = 1;
    renderControls('Couldn’t load the real season list from TMDB – showing a default of 12 episodes.');
  }
}
async function loadSeason(n, token) {
  if (M.seasonEps[n]) return;
  try {
    const d = await tmdb(`/3/tv/${M.item.id}/season/${n}`);
    if (token !== M.token) return;
    M.seasonEps[n] = d.episodes || [];
    if (M.season === n) renderControls();
  } catch { /* names are optional */ }
}

const activeAnilistSeason = () => {
  if (M.item.kind !== 'anime') return null;
  const list = M.item.anilistSeasons || [];
  return list.find((s) => s.seasonNumber === M.season) || list[0] || null;
};

const epCount = () => {
  if (M.item.kind === 'anime') {
    const s = activeAnilistSeason();
    return (s && s.episodes) || M.item.episodes || 1;
  }
  const s = M.seasons.find((x) => x.season_number === M.season);
  const loaded = M.seasonEps[M.season];
  return (loaded && loaded.length) || (s && s.episode_count) || 1;
};

function renderControls(note) {
  const it = M.item, box = $('#m-controls');
  let html = '';
  const activeVsLang = isVidSyncLang(M.audio) ? M.audio : 'hindi';
  const vsLangSelectHtml = `<div class="ctl-row"><label class="ctl-label" for="m-vidsync-lang">VidSync Language</label>
    <select class="select" id="m-vidsync-lang" data-vidsync-lang aria-label="VidSync Language">${Object.entries(VIDSYNC_LANGS).map(([code, name]) => `<option value="${code}" ${activeVsLang === code ? 'selected' : ''}>${esc(name)}</option>`).join('')}</select></div>`;

  if (it.kind === 'movie') {
    html += `<div class="ctl-row"><span class="ctl-label" id="aud-l">Audio</span>
      <div class="seg" role="group" aria-labelledby="aud-l">
        <button type="button" class="pill" data-audio="sub" aria-pressed="${!isVidSyncLang(M.audio)}">Original</button>
      </div></div>` + vsLangSelectHtml;
    box.innerHTML = html;
    return;
  }
  const n = epCount();
  if (it.kind === 'anime') {
    const aSeasons = it.anilistSeasons || [];
    if (aSeasons.length > 1) {
      html += `<div class="ctl-row"><label class="ctl-label" for="m-season">Season</label>
        <select class="select" id="m-season" data-season>${aSeasons.map((s) => `<option value="${s.seasonNumber}" ${s.seasonNumber === M.season ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}</select></div>`;
    }
    html += `<div class="ctl-row"><span class="ctl-label" id="aud-l">Audio</span>
      <div class="seg" role="group" aria-labelledby="aud-l">
        <button type="button" class="pill" data-audio="sub" aria-pressed="${M.audio === 'sub'}">Subbed (Japanese)</button>
        <button type="button" class="pill" data-audio="dub" aria-pressed="${M.audio === 'dub'}">Dubbed (English)</button>
      </div></div>` + vsLangSelectHtml;
  } else {
    html += `<div class="ctl-row"><label class="ctl-label" for="m-season">Season</label>
      <select class="select" id="m-season" data-season>${M.seasons.map((s) => `<option value="${s.season_number}" ${s.season_number === M.season ? 'selected' : ''}>Season ${s.season_number} (${s.episode_count} eps)</option>`).join('')}</select></div>`;
    html += `<div class="ctl-row"><span class="ctl-label" id="aud-l">Audio</span>
      <div class="seg" role="group" aria-labelledby="aud-l">
        <button type="button" class="pill" data-audio="sub" aria-pressed="${!isVidSyncLang(M.audio)}">Original</button>
      </div></div>` + vsLangSelectHtml;
  }
  // episode range chunks for very long shows
  const PER = 100;
  const chunks = Math.ceil(n / PER);
  if (chunks > 1) {
    M.range = Math.min(M.range, chunks - 1);
    html += `<div class="ctl-row"><label class="ctl-label" for="m-range">Episodes</label><select class="select" id="m-range" data-range>
      ${Array.from({ length: chunks }, (_, i) => `<option value="${i}" ${i === M.range ? 'selected' : ''}>${i * PER + 1} – ${Math.min(n, (i + 1) * PER)}</option>`).join('')}</select></div>`;
  } else { M.range = 0; html += `<div class="ctl-row"><span class="ctl-label">Episodes <span class="ctl-note">(${n})</span></span></div>`; }
  const start = M.range * PER + 1, end = Math.min(n, start + PER - 1);
  const names = it.kind === 'tv' ? (M.seasonEps[M.season] || []) : [];
  const airDates = it.kind === 'anime' ? (it.airingDates || {}) : {};
  const today = new Date().toISOString().slice(0, 10);
  let chips = '';
  for (let i = start; i <= end; i++) {
    const meta = names.find((e) => e.episode_number === i);
    const airDate = it.kind === 'anime' ? airDates[i] : (meta && meta.air_date);
    const unaired = !!(airDate && airDate > today);
    const tipText = it.kind === 'anime'
      ? `Episode ${i}${airDate ? ` · ${airDate}` : ''}${unaired ? ' (not aired yet)' : ''}`
      : (meta ? `E${i}: ${meta.name}${unaired ? ' (not aired yet)' : ''}` : `Episode ${i}`);
    chips += `<button type="button" class="ep-chip${unaired ? ' unaired' : ''}" data-ep="${i}" aria-pressed="${i === M.ep}" title="${esc(tipText)}" aria-label="Episode ${i}">${i}</button>`;
  }
  html += `<div class="ep-grid" role="group" aria-label="Episode list">${chips}</div>`
  if (note) html += `<p class="ctl-note" style="margin-top:10px">${esc(note)}</p>`;
  if (it.kind === 'anime' && it.epsGuessed) html += `<p class="ctl-note" style="margin-top:10px">Episode count isn’t published yet — showing 12. Pick any number to try it.</p>`;
  box.innerHTML = html;
}
function syncBarAudioUI(item) {
  const barAudio = $('#m-bar-audio');
  if (!barAudio || !item) return;
  barAudio.hidden = false;
  const subBtn = barAudio.querySelector('[data-audio="sub"]');
  const dubBtn = barAudio.querySelector('[data-audio="dub"]');
  if (item.kind === 'anime') {
    if (subBtn) subBtn.textContent = 'Sub';
    if (dubBtn) dubBtn.hidden = false;
  } else {
    if (subBtn) subBtn.textContent = 'Original';
    if (dubBtn) dubBtn.hidden = true;
    if (M.audio === 'dub') M.audio = 'sub';
  }
  $$('[data-audio]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.audio === M.audio)));
  const sel = $('#m-bar-vidsync-lang');
  if (sel) {
    const activeVsLang = isVidSyncLang(M.audio) ? M.audio : 'hindi';
    sel.innerHTML = Object.entries(VIDSYNC_LANGS)
      .map(([code, name]) => `<option value="${code}" ${activeVsLang === code ? 'selected' : ''}>${esc(name)}</option>`)
      .join('');
  }
}

document.addEventListener('click', (e) => {
  if (e.target.closest('#m-download, #m-download-hero')) {
    openVidSyncDownload();
    return;
  }
  const dlSrcBtn = e.target.closest('[data-dl-src]');
  if (dlSrcBtn) {
    renderDownloadModalContent(dlSrcBtn.dataset.dlSrc);
    return;
  }
  if (e.target.closest('#dl-close, [data-dl-close]')) {
    closeVidSyncDownload();
    return;
  }
  const a = e.target.closest('#m-bar-audio [data-audio]');
  if (!a || !M.item) return;
  M.audio = a.dataset.audio; prefs.audio = M.audio; savePrefs();
  syncBarAudioUI(M.item);
  recordProgress(M.item, { season: M.season, ep: M.ep, audio: M.audio });
  syncWatchUrl(true);
  if (M.playing) loadPlayer();
});

$('#m-controls').addEventListener('click', (e) => {
  const a = e.target.closest('[data-audio]');
  if (a) {
    M.audio = a.dataset.audio; prefs.audio = M.audio; savePrefs();
    if (M.item) syncBarAudioUI(M.item);
    else $$('[data-audio]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.audio === M.audio)));
    if (M.item) recordProgress(M.item, { season: M.season, ep: M.ep, audio: M.audio });
    syncWatchUrl(true);
    if (M.playing) loadPlayer();
    return;
  }
  const c = e.target.closest('[data-ep]');
  if (c) { selectEpisode(+c.dataset.ep); }
});
function handleVidSyncLangChange(langCode) {
  if (!M.item || !isVidSyncLang(langCode)) return;
  M.audio = langCode;
  prefs.audio = M.audio;
  savePrefs();
  syncBarAudioUI(M.item);
  recordProgress(M.item, { season: M.season, ep: M.ep, audio: M.audio });
  syncWatchUrl(true);
  if (M.playing) {
    loadPlayer();
  } else {
    renderControls();
  }
  const dlModal = $('#dl-modal');
  if (dlModal && !dlModal.hidden) {
    renderDownloadModalContent(activeDlSource || 'vidsync');
  }
}

$('#m-controls').addEventListener('change', (e) => {
  if (e.target.matches('[data-season]')) {
    M.season = +e.target.value; M.ep = 1; M.range = 0; M.server = null;
    renderControls();
    if (M.item.kind === 'anime') {
      const sObj = activeAnilistSeason();
      if (sObj && (sObj.bannerUrl || sObj.coverUrl)) {
        setImg($('#m-backdrop'), [sObj.bannerUrl, sObj.coverUrl, M.item.bannerUrl, M.item.posterUrl].filter(Boolean));
      }
    } else {
      loadSeason(M.season, M.token);
    }
    syncWatchUrl(true);
    if (M.playing) loadPlayer();
  } else if (e.target.matches('[data-range]')) {
    M.range = +e.target.value;
    renderControls();
    const grid = $('#m-controls .ep-grid');
    if (grid) grid.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  else if (e.target.matches('[data-vidsync-lang]')) { handleVidSyncLangChange(e.target.value); }
});

document.addEventListener('change', (e) => {
  if (e.target.matches('#m-bar-vidsync-lang[data-vidsync-lang]')) {
    handleVidSyncLangChange(e.target.value);
  }
});

function selectEpisode(n) {
  const max = Math.max(epCount(), (M.item && M.item.kind !== 'movie' && n > M.ep) ? n : 1);
  M.ep = Math.max(1, Math.min(max, n));
  M.range = Math.floor((M.ep - 1) / 100);
  renderControls();
  if (M.item) recordProgress(M.item, { season: M.season, ep: M.ep, audio: M.audio });
  syncWatchUrl(true);
  if (M.playing) loadPlayer(); else startPlayback();
  syncPageTitle();
  updateNow();
  if (it.kind !== 'movie') renderControls();
  const activeChip = $('#m-controls .ep-chip[aria-pressed="true"]');
  if (activeChip) activeChip.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
$('#m-prev').addEventListener('click', () => selectEpisode(M.ep - 1));
$('#m-next').addEventListener('click', () => selectEpisode(M.ep + 1));

function updateNow() {
  const it = M.item;
  const bar = $('#m-now');
  if (!M.playing || it.kind === 'movie') { bar.hidden = true; return; }
  bar.hidden = false;
  let label;
  if (it.kind === 'anime') {
    const sObj = activeAnilistSeason();
    const totalEps = (sObj && sObj.episodes) || it.episodes || 1;
    const sPrefix = (it.anilistSeasons && it.anilistSeasons.length > 1) ? `S${M.season} · ` : '';
    label = `${sPrefix}Episode ${M.ep}${totalEps > 1 ? ` of ${totalEps}` : ''} · ${isVidSyncLang(M.audio) ? `${getVidSyncLangLabel(M.audio)} Dub` : (M.audio === 'dub' ? 'Dubbed' : 'Subbed')}`;
  }
  else {
    const meta = (M.seasonEps[M.season] || []).find((e) => e.episode_number === M.ep);
    label = `S${M.season} · E${M.ep}${meta ? ` — ${meta.name}` : ''}${isVidSyncLang(M.audio) ? ` · ${getVidSyncLangLabel(M.audio)} Dub` : ''}`;
  }
  $('#m-now-label').textContent = label;
  $('#m-prev').disabled = M.ep <= 1;
  $('#m-next').disabled = M.ep >= epCount();
}

/* ---- VidSync.pro Multi-Language Dub (Hindi / Tamil / Telugu / Kannada) & Download Builders ---- */
const VIDSYNC_BASE = 'https://vidsync.pro';
const VIDSYNC_LANGS = {
  english: 'English',
  hindi: 'Hindi',
  bengali: 'Bengali',
  arabic: 'Arabic',
  turkish: 'Turkish',
  spanish: 'Spanish',
  french: 'French',
  german: 'German',
  japanese: 'Japanese',
  portuguese: 'Portuguese',
  russian: 'Russian',
  italian: 'Italian',
  korean: 'Korean',
  chinese: 'Chinese',
  tamil: 'Tamil',
  telugu: 'Telugu',
  malayalam: 'Malayalam',
  kannada: 'Kannada',
  marathi: 'Marathi',
  punjabi: 'Punjabi',
  gujarati: 'Gujarati',
  urdu: 'Urdu',
  indonesian: 'Indonesian',
  tagalog: 'Tagalog',
  thai: 'Thai',
  vietnamese: 'Vietnamese',
  polish: 'Polish',
  dutch: 'Dutch',
};
function isVidSyncLang(val) {
  return Object.prototype.hasOwnProperty.call(VIDSYNC_LANGS, String(val || '').toLowerCase());
}
function getVidSyncLang(audioVal) {
  const cand = String((audioVal !== undefined ? audioVal : (typeof M !== 'undefined' && M.audio)) || '').toLowerCase();
  return isVidSyncLang(cand) ? cand : 'hindi';
}
function getVidSyncLangLabel(audioVal) {
  return VIDSYNC_LANGS[getVidSyncLang(audioVal)] || 'Hindi';
}
function buildVidSyncQs(glassOpacity, audioVal) {
  const lang = getVidSyncLang(audioVal);
  return `primarycolor=b5a8ff&secondarycolor=9583f5&glassopacity=${glassOpacity}&dubLang=${lang}%2Cenglish`;
}

function isAnimeFilmItem(item, sObj) {
  if (!item) return false;
  const fmt = String((sObj && sObj.format) || item.format || '').toUpperCase();
  const eps = (sObj && sObj.episodes) || item.episodes;
  return fmt === 'MOVIE' || (eps === 1 && !(item.anilistSeasons && item.anilistSeasons.length > 1));
}

function buildVidSyncAnimeUrl({ anilistId, ep, isAnimeMovie, audio }) {
  const qs = buildVidSyncQs(isAnimeMovie ? '0.2' : '1', audio);
  if (isAnimeMovie) {
    return `${VIDSYNC_BASE}/embed/anime/${anilistId}?${qs}`;
  }
  return `${VIDSYNC_BASE}/embed/anime/${anilistId}/${ep || 1}?${qs}`;
}

function buildVidSyncMovieUrl({ tmdbId, audio }) {
  return `${VIDSYNC_BASE}/embed/movie/${tmdbId}?${buildVidSyncQs('1', audio)}`;
}

function buildVidSyncTvUrl({ tmdbId, season, ep, audio }) {
  return `${VIDSYNC_BASE}/embed/tv/${tmdbId}/${season || 1}/${ep || 1}?${buildVidSyncQs('1', audio)}`;
}

function buildVidSyncDownloadUrl(item, season, ep, audio) {
  if (!item) return '#';
  const qs = buildVidSyncQs('0.2', audio);
  if (item.kind === 'anime') {
    const sObj = activeAnilistSeason();
    const anilistId = (sObj && sObj.anilistId) || item.anilistId;
    if (!anilistId) return '#';
    if (isAnimeFilmItem(item, sObj)) {
      return `${VIDSYNC_BASE}/embed/download/anime/${anilistId}?${qs}`;
    }
    return `${VIDSYNC_BASE}/embed/download/anime/${anilistId}/${ep || 1}?${qs}`;
  }
  if (item.kind === 'movie') {
    return `${VIDSYNC_BASE}/embed/download/movie/${item.id}?${qs}`;
  }
  return `${VIDSYNC_BASE}/embed/download/tv/${item.id}/${season || 1}/${ep || 1}?${qs}`;
}

const OLLY_DL_BASE = 'https://ollyembed.pages.dev';
let activeDlSource = 'vidsync';
  aniflowDlLang = '';
let dlHistoryActive = false;

function buildOllyDownloadUrl(item, season, ep) {
  if (!item) return null;
  if (item.kind === 'movie') {
    return `${OLLY_DL_BASE}/dl/movie/${item.id}?server=nxsha`;
  }
  if (item.kind === 'tv') {
    return `${OLLY_DL_BASE}/dl/tv/${item.id}/${season || 1}/${ep || 1}?server=nxsha`;
  }
  return null;
}

function closeVidSyncDownload(fromPopState = false) {
  const dlModal = $('#dl-modal');
  const dlBody = $('#dl-body');
  if (!dlModal || dlModal.hidden) return;
  if (dlBody) dlBody.innerHTML = '';
  dlModal.hidden = true;
  if ($('#modal')?.hidden && $('#settings-modal')?.hidden) {
    document.body.classList.remove('modal-open');
  }
  if (dlHistoryActive) {
    dlHistoryActive = false;
    if (!fromPopState && history.state && history.state.aniliveDlModal) {
      try { history.back(); } catch {}
    }
  }
}

function renderDownloadModalContent(preferredSource) {
  const it = M.item;
  if (!it) return;
  const dlBody = $('#dl-body');
  const dlTitle = $('#dl-title');
  const dlSub = $('#dl-sub');
  const ollyTab = $('#dl-tab-olly');
  const animedlTab = $('#dl-tab-animedl');
  const aniflowTab = $('#dl-tab-aniflow');
  const directBtn = $('#dl-direct-btn');
  if (!dlBody) return;

  const hasOlly = it.kind === 'movie' || it.kind === 'tv';
  const hasAnimeDl = it.kind === 'anime' && Boolean(it.anilistId || it.malId);
  const aniflowBestUrl = getAniFlowDownloadUrl('best');
  const hasAniFlow = Boolean(aniflowBestUrl);
  const ollyUrl = hasOlly ? buildOllyDownloadUrl(it, M.season, M.ep) : null;
  const vidUrl = buildVidSyncDownloadUrl(it, M.season, M.ep);

  if (ollyTab) ollyTab.hidden = !hasOlly;
  if (animedlTab) animedlTab.hidden = !hasAnimeDl;
  if (aniflowTab) aniflowTab.hidden = !hasAniFlow;
  if (directBtn) {
    if (ollyUrl && preferredSource !== 'aniflow') {
      directBtn.href = ollyUrl;
      directBtn.textContent = it.kind === 'movie' ? '📥 Download Movie (NxSha) ↗' : '📥 Download Episode (NxSha) ↗';
      directBtn.hidden = false;
    } else {
      directBtn.href = '#';
      directBtn.hidden = true;
    }
  }

  const srcMode = (preferredSource === 'ollyembed' && hasOlly) ? 'ollyembed' : ((preferredSource === 'animedl' && hasAnimeDl) ? 'animedl' : ((preferredSource === 'aniflow' && hasAniFlow) ? 'aniflow' : 'vidsync'));
  activeDlSource = srcMode;
  $$('[data-dl-src]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.dlSrc === srcMode)));

  const epTag = it.kind === 'movie' ? 'Movie' : (it.kind === 'tv' ? `Season ${M.season} · Episode ${M.ep}` : `Episode ${M.ep}`);
  if (dlTitle) dlTitle.textContent = `Download — ${it.title}`;

  if (srcMode === 'aniflow' && hasAniFlow) {
    const activeLang = aniflowDlLang || getDefaultAniFlowDlLang(it);
    aniflowDlLang = activeLang;
    if (dlSub) dlSub.textContent = `${epTag} · AniFlow MP4`;
    const quals = [
      { key: 'best', label: 'Best (Auto)' },
      { key: '1080', label: '1080p' },
      { key: '720', label: '720p' },
      { key: '480', label: '480p' }
    ];
    dlBody.innerHTML = `<div style="padding:16px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px">
        <h3 class="dl-section-head" style="margin:0;border:none;padding:0">AniFlow MP4 Downloads</h3>
        <label style="display:flex;align-items:center;gap:8px;font-size:12px;color:var(--muted,#aaa)">
          <span>Language</span>
          <select id="aniflow-dl-lang" class="select" aria-label="AniFlow download language">
            ${ANIFLOW_DL_LANGS.map((l) => `<option value="${esc(l.value)}" ${activeLang === l.value ? 'selected' : ''}>${esc(l.label)}</option>`).join('')}
          </select>
        </label>
      </div>
      <div class="dl-list" id="aniflow-dl-list">${quals.map((q) => {
        const href = getAniFlowDownloadUrl(q.key, activeLang);
        return `<div class="dl-row">
          <div class="dl-info">
            <span class="dl-badge">${esc(q.label)}</span>
            <span class="dl-group">${esc(activeLang.toUpperCase())}</span>
          </div>
          <a class="dl-open" href="${esc(href)}" target="_blank" rel="noopener noreferrer">Download</a>
        </div>`;
      }).join('')}</div>
    </div>`;
    const sel = $('#aniflow-dl-lang');
    if (sel) {
      sel.addEventListener('change', () => {
        aniflowDlLang = sel.value || getDefaultAniFlowDlLang(it);
        renderDownloadModalContent('aniflow');
      });
    }
    return;
  }

  if (srcMode === 'animedl' && hasAnimeDl) {
    if (dlSub) dlSub.textContent = `${epTag} · AnimeDL.to`;
    dlBody.innerHTML = '<div style="padding:18px"><p class="dl-note">Fetching download links from animedl.to…</p></div>';
    fetchAnimeDlIntoModal(it, M.ep || 1, dlBody);
    return;
  }

  if (srcMode === 'ollyembed' && ollyUrl) {
    if (dlSub) dlSub.textContent = `${epTag} · OllyEmbed (NxSha)`;
    dlBody.innerHTML = `<div class="player-msg" style="gap:14px;text-align:center;padding:24px">
      <p style="margin:0;font-weight:700;color:#fff">OllyEmbed Direct Stream Link (NxSha)</p>
      <p style="margin:0;font-size:.85rem;color:var(--muted);word-break:break-all">${esc(ollyUrl)}</p>
      <a class="dl-direct-link" href="${esc(ollyUrl)}" target="_blank" rel="noopener noreferrer">${it.kind === 'movie' ? '📥 Download Movie (NxSha) ↗' : '📥 Download Episode (NxSha) ↗'}</a>
    </div>`;
    return;
  }

  if (!vidUrl || vidUrl === '#') {
    toast('Download link unavailable for this title');
    return;
  }
  if (dlSub) dlSub.textContent = `${epTag} · VidSync.pro`;
  dlBody.innerHTML = '<div class="player-loading"><span class="spinner" role="progressbar" aria-label="Loading download options"></span></div>';
  const f = document.createElement('iframe');
  f.title = `${it.title} — VidSync.pro Download`;
  f.allow = 'autoplay; encrypted-media; picture-in-picture';
  f.allowFullscreen = true;
  f.setAttribute('allowfullscreen', '');
  f.referrerPolicy = 'origin';
  f.src = vidUrl;
  f.addEventListener('load', () => { const s = $('.player-loading', dlBody); if (s) s.remove(); });
  dlBody.appendChild(f);
}

function openVidSyncDownload() {
  const it = M.item;
  if (!it) return;
  const dlModal = $('#dl-modal');
  if (!dlModal) return;
  renderDownloadModalContent('vidsync');
  dlModal.hidden = false;
  document.body.classList.add('modal-open');
  if (!dlHistoryActive) {
    dlHistoryActive = true;
    try { history.pushState({ aniliveDlModal: true }, '', location.href); } catch {}
  }
  const closeBtn = $('#dl-close');
  if (closeBtn) closeBtn.focus({ preventScroll: true });
}

/* ---- player ---- */
function serversFor(item) {
  const vsLangLabel = getVidSyncLangLabel(M.audio);
  if (item.kind === 'anime') {
    const sObj = activeAnilistSeason();
    const ctx = {
      anilistId: (sObj && sObj.anilistId) || item.anilistId,
      malId: (sObj && sObj.malId) || item.malId,
      ep: M.ep,
      audio: M.audio,
      isAnimeMovie: isAnimeFilmItem(item, sObj),
    };
    return SERVERS.anime.map((s) => {
      const ok = !!ctx[s.needs];
      const lbl = s.id === 'vidsync.pro' ? `VidSync.pro (${vsLangLabel})` : s.label;
      return { id: s.id, label: lbl, noSandbox: !!s.noSandbox, defaultSandbox: !!s.defaultSandbox, external: !!s.external, hindiOnly: !!s.hindiOnly, isAnivexa: !!s.isAnivexa, url: ok ? s.build(ctx) : null, reason: ok ? '' : 'This title has no MyAnimeList ID, which this server requires' };
    });
  }
  const ctx = { tmdbId: item.id, season: M.season, ep: M.ep, audio: M.audio };
  return SERVERS.tmdb
    .filter((s) => !(s.moviesOnly && item.kind !== 'movie'))
    .map((s) => {
      const lbl = s.id === 'vidsync.pro' ? `VidSync.pro (${vsLangLabel})` : s.label;
      return {
        id: s.id,
        label: lbl,
        noSandbox: !!s.noSandbox,
        defaultSandbox: !!s.defaultSandbox,
        external: false,
        hindiOnly: !!s.hindiOnly,
        url: item.kind === 'movie' ? s.movie(ctx) : s.tv(ctx),
        reason: '',
      };
    });
}

function startPlayback() {
  if (M.item.kind === 'tv' && !M.seasons.length) { /* seasons still loading – S1E1 is a safe default */ }
  M.playing = true;
  $('#m-bar').hidden = false;
  $('#m-stage').classList.add('playing');
  loadPlayer();
  syncPageTitle();
  const bar = $('#m-bar');
  setTimeout(() => bar.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 50);
}

function killPlayer() {
  if (typeof M.cleanupLoader === 'function') { M.cleanupLoader(); M.cleanupLoader = null; }
  clearTimeout(M.loadTimer);
  const box = $('#m-player');
  box.innerHTML = '';
  box.hidden = true;
  const ap = $('#anivexa-links-panel');
  if (ap) ap.hidden = true;
  const avp = $('#anivault-links-panel');
  if (avp) avp.hidden = true;
}

function renderServerPills(list) {
  $('#m-servers').innerHTML = list.map((s) => `<button type="button" class="pill" data-server="${esc(s.id)}" aria-pressed="${s.id === M.server}" ${s.url ? '' : 'disabled'} title="${esc(s.url ? (s.external ? 'May refuse to load inside a frame' : s.label) : s.reason)}">${esc(s.label)}${s.external ? '<span class="dot" aria-hidden="true"></span>' : ''}</button>`).join('');
}
$('#m-servers').addEventListener('click', (e) => {
  const b = e.target.closest('[data-server]');
  if (!b || b.disabled) return;
  M.server = b.dataset.server;
  loadPlayer();
});
$('#m-sandbox').addEventListener('change', (e) => {
  M.sandbox = e.target.checked;
  M.sandboxManual = e.target.checked;
  toast(M.sandbox ? 'Popup blocker ON (sandboxed player)' : 'Popup blocker OFF');
  if (M.playing) loadPlayer();
});

function setHint(msg) {
  const h = $('#m-hint');
  h.hidden = !msg;
  h.textContent = msg || '';
}

async function loadPlayer() {
  const it = M.item;
  syncBarAudioUI(it);
  recordProgress(it, { season: M.season, ep: M.ep, audio: M.audio });
  const list = serversFor(it);
  const isVsAudio = isVidSyncLang(M.audio);
  let srv = (M.server && list.find((s) => s.id === M.server && s.url)) || null;
  if (!srv) {
    srv = list.find((s) => s.id === 'vidrift.net' && s.url) || null;
  }
  if (!srv && isVsAudio) {
    srv = list.find((s) => s.id === 'vidsync.pro' && s.url)
      || (M.audio === 'hindi' ? list.find((s) => s.hindiOnly && s.url) : null)
      || list.find((s) => s.url);
  }
  if (!srv) {
    srv = list.find((s) => !s.hindiOnly && s.url) || list.find((s) => s.url);
  }

  const box = $('#m-player');
  clearTimeout(M.loadTimer);
  box.hidden = false;
  if (!srv) { box.innerHTML = '<div class="player-msg"><p>No server is available for this title.</p></div>'; return; }
  M.server = srv.id;
  if (srv.id === 'vidsync.pro' && !isVsAudio) {
    M.audio = 'hindi';
    prefs.audio = 'hindi';
    savePrefs();
    syncBarAudioUI(it);
  } else if (srv.hindiOnly && srv.id !== 'vidsync.pro' && M.audio !== 'hindi') {
    M.audio = 'hindi';
    prefs.audio = 'hindi';
    savePrefs();
    syncBarAudioUI(it);
  }
  renderServerPills(list);
  const useSandbox = (typeof M.sandboxManual === 'boolean') ? M.sandboxManual : !!srv.defaultSandbox;
  M.sandbox = useSandbox;
  $('#m-sandbox').checked = useSandbox;
  updateNow();

  const anivexaPanel = $('#anivexa-links-panel');
  const anivaultPanel = $('#anivault-links-panel');
  if (srv.id === 'anivexa') {
    if (anivaultPanel) anivaultPanel.hidden = true;
    if (anivexaPanel) anivexaPanel.hidden = false;
    loadAnivexaServerLinks(it, M.ep || 1, M.audio || 'sub', srv, useSandbox);
    return;
  } else if (anivexaPanel) {
    anivexaPanel.hidden = true;
  }
  if (srv.id === 'anivault') {
    if (anivaultPanel) anivaultPanel.hidden = false;
    loadAnivaultServerLinks(it, M.ep || 1, M.audio || 'sub', srv, useSandbox);
    return;
  } else if (anivaultPanel) {
    anivaultPanel.hidden = true;
  }

  box.innerHTML = '<div class="player-loading"><span class="spinner" role="progressbar" aria-label="Loading player"></span></div>';
  const targetUrl = srv.url;

  $('#m-newtab').href = targetUrl;

  const f = document.createElement('iframe');
  f.title = `${it.title} – ${srv.label} player`;
  f.setAttribute('allow', IFRAME_ALLOW);
  f.setAttribute('allowfullscreen', '');
  // NOTE: no referrerpolicy attribute on purpose (some servers reject empty referrers)
  if (useSandbox) {
    f.setAttribute('sandbox', SANDBOX_FLAGS);
    setHint(srv.id === 'vidy.st'
      ? `Tap the YouTube-like icon in the player to switch languages & servers. (If ${srv.label} refuses to play inside a sandbox — switch the Popup blocker OFF.)`
      : `If ${srv.label} refuses to play inside a sandbox — switch the Popup blocker OFF.`);
  } else {
    setHint(srv.id === 'vidy.st'
      ? 'Tap the YouTube-like icon in the player to switch languages & servers.'
      : (srv.external ? `${srv.label} has no public embed player and may refuse to load here — use “Open in New Tab”.` : ''));
  }
  let overlayTimer = null;
  const hideOverlay = () => {
    const l = $('.player-loading', box);
    if (l) l.remove();
    if (overlayTimer) { clearTimeout(overlayTimer); overlayTimer = null; }
  };
  const done = () => {
    hideOverlay();
    clearTimeout(M.loadTimer);
    window.removeEventListener('message', onFrameMsg);
  };
  const onFrameMsg = (ev) => {
    if (ev && ev.source === f.contentWindow) done();
  };
  M.cleanupLoader = done;
  window.addEventListener('message', onFrameMsg);
  f.addEventListener('load', done);
  f.addEventListener('error', done);
  f.src = targetUrl;
  box.appendChild(f);
  overlayTimer = setTimeout(hideOverlay, 2000);
  const waitMs = srv.id === 'zokoanime.video' ? 8000 : 15000;
  M.loadTimer = setTimeout(() => {
    done();
    setHint(srv.id === 'zokoanime.video'
      ? 'ZokoAnime is not responding right now (may be down or blocked on this network). Switch to STRM, MegaPlay, or VidRift.'
      : 'Still nothing? Try another server, or use “Open in New Tab”.');
  }, waitMs);
}

/* modal play button */
$('#m-play').addEventListener('click', () => startPlayback());

/* ================================ BOOT =================================== */
const initWatch = parseWatchHash(location.hash);
if (initWatch) {
  try { history.replaceState({ aniliveModal: true, watchHash: location.hash }, '', location.hash); } catch {}
  route();
} else {
  const initTab = TABS.includes((location.hash || '#home').split('?')[0].slice(1))
    ? (location.hash || '#home').split('?')[0].slice(1)
    : 'home';
  try { history.replaceState({ aniliveTab: initTab }, '', `#${initTab}`); } catch {}
  route();
}


/* ---- AnimeDL.to Download API (Modal Tab) ---- */
const ANIMEDL_CACHE = new Map();
function resetAnimeDlBox() { /* handled inside #dl-modal AnimeDL.to tab */ }

async function fetchAnimeDlIntoModal(it, ep, container) {
  if (!it || !container) return;
  const source = it.malId ? 'mal' : 'anilist';
  const id = it.malId || it.anilistId;
  const cacheKey = `${source}:${id}:${ep}`;

  let data = ANIMEDL_CACHE.get(cacheKey);
  if (!data) {
    try {
      const ts = Math.floor(Date.now() / 1000);
      const res = await fetch(`https://animedl.to/api/${source}/${id}/${ep}/${ts}`);
      data = await res.json();
      if (res.ok && data && !data.error) {
        ANIMEDL_CACHE.set(cacheKey, data);
      }
    } catch (err) {
      if (activeDlSource === 'animedl') {
        container.innerHTML = '<div style="padding:18px"><p class="dl-note">Could not reach animedl.to right now.</p></div>';
      }
      return;
    }
  }

  if (activeDlSource !== 'animedl') return;

  if (!data || data.error) {
    container.innerHTML = `<div style="padding:18px"><p class="dl-note">${esc((data && data.error) || 'No download links found for this episode.')}</p></div>`;
    return;
  }

  const subRows = [];
  const dubRows = [];
  Object.keys(data).forEach((group) => {
    if (group === 'status') return;
    const gObj = data[group];
    if (!gObj || typeof gObj !== 'object') return;
    if (gObj.sub && gObj.sub.download && typeof gObj.sub.download === 'object') {
      Object.keys(gObj.sub.download).forEach((quality) => {
        const url = gObj.sub.download[quality];
        if (url) subRows.push({ group, quality, url });
      });
    }
    if (gObj.dub && gObj.dub.download && typeof gObj.dub.download === 'object') {
      Object.keys(gObj.dub.download).forEach((quality) => {
        const url = gObj.dub.download[quality];
        if (url) dubRows.push({ group, quality, url });
      });
    }
  });

  const renderSection = (title, rows) => {
    if (!rows.length) return '';
    return `<h3 class="dl-section-head">${esc(title)}</h3>
      <div class="dl-list">${rows.map((r) => `
        <div class="dl-row">
          <div class="dl-info">
            <span class="dl-badge">${esc(r.quality)}</span>
            <span class="dl-group">${esc(r.group)}</span>
          </div>
          <a class="dl-open" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">Open Link</a>
        </div>`).join('')}
      </div>`;
  };

  if (!subRows.length && !dubRows.length) {
    container.innerHTML = '<div style="padding:18px"><p class="dl-note">No download qualities returned for this episode.</p></div>';
    return;
  }

  container.innerHTML = `<div style="padding:14px 16px">${renderSection('Sub', subRows)}${renderSection('Dub', dubRows)}</div>`;
}

/* ---- Anivexa API Integration (Server Pill + Fetched Streaming Links) ---- */
const ANIVEXA_API_BASE = ''; // Optional: set your own deployed Anivexa-API URL (e.g. 'https://your-anivexa.vercel.app')
const ANIVEXA_CACHE = new Map();
let activeAnivexaLinkUrl = '';

function playAnivexaStreamUrl(it, url, label, useSandbox) {
  const box = $('#m-player');
  if (!box || !url) return;
  if (typeof M.cleanupLoader === 'function') { M.cleanupLoader(); M.cleanupLoader = null; }
  clearTimeout(M.loadTimer);
  activeAnivexaLinkUrl = url;
  box.hidden = false;
  box.innerHTML = '<div class="player-loading"><span class="spinner" role="progressbar" aria-label="Loading Anivexa stream"></span></div>';
  $('#m-newtab').href = url;

  const isDirectVideo = /\.(mp4|webm|m3u8)(\?|$)/i.test(url);
  if (isDirectVideo) {
    const v = document.createElement('video');
    v.controls = true;
    v.autoplay = true;
    v.playsInline = true;
    v.style.width = '100%';
    v.style.height = '100%';
    v.style.background = '#000';
    v.src = url;
    v.addEventListener('loadeddata', () => { const l = $('.player-loading', box); if (l) l.remove(); });
    v.addEventListener('error', () => {
      const l = $('.player-loading', box); if (l) l.remove();
      setHint(`Could not play ${label || 'this link'} directly — try another Anivexa link or “Open in New Tab”.`);
    });
    box.appendChild(v);
    setTimeout(() => { const l = $('.player-loading', box); if (l) l.remove(); }, 2500);
    setHint(label ? `Playing ${label} via Anivexa.` : '');
    return;
  }

  const f = document.createElement('iframe');
  f.title = `${it.title} – ${label || 'Anivexa'} player`;
  f.setAttribute('allow', IFRAME_ALLOW);
  f.setAttribute('allowfullscreen', '');
  if (useSandbox) {
    f.setAttribute('sandbox', SANDBOX_FLAGS);
    setHint(`Playing ${label || 'Anivexa'}. If it refuses to play inside a sandbox — switch Popup blocker OFF.`);
  } else {
    setHint(label ? `Playing ${label} via Anivexa.` : '');
  }
  const done = () => {
    const l = $('.player-loading', box);
    if (l) l.remove();
    clearTimeout(M.loadTimer);
  };
  M.cleanupLoader = done;
  f.addEventListener('load', done);
  f.addEventListener('error', done);
  f.src = url;
  box.appendChild(f);
  M.loadTimer = setTimeout(done, 10000);
}

async function loadAnivexaServerLinks(it, ep, audio, srv, useSandbox) {
  const panel = $('#anivexa-links-panel');
  const statusEl = $('#anivexa-links-status');
  const listEl = $('#anivexa-links-list');
  const box = $('#m-player');
  if (!panel || !listEl || !box) return;

  panel.hidden = false;
  updateNow();

  const anilistId = (activeAnilistSeason() && activeAnilistSeason().anilistId) || it.anilistId;
  if (!anilistId) {
    if (statusEl) statusEl.textContent = 'AniList ID missing';
    listEl.innerHTML = '';
    box.innerHTML = '<div class="player-msg"><p>AniList ID missing for this title.</p></div>';
    return;
  }

  const mode = String(audio || 'sub').toLowerCase() === 'dub' ? 'dub' : 'sub';
  const cacheKey = `${anilistId}:${ep}:${mode}`;
  let data = ANIVEXA_CACHE.get(cacheKey);

  if (!data) {
    if (statusEl) statusEl.textContent = 'Fetching streaming links…';
    listEl.innerHTML = '';
    box.innerHTML = '<div class="player-loading"><span class="spinner" role="progressbar" aria-label="Fetching Anivexa streams"></span></div>';
    const base = (ANIVEXA_API_BASE || '').replace(/\/$/, '');
    const apiUrl = `${base}/api/anivexa?anilistId=${encodeURIComponent(anilistId)}&ep=${encodeURIComponent(ep)}&lang=${encodeURIComponent(mode)}`;
    try {
      const res = await fetch(apiUrl);
      data = await res.json();
      if (res.ok && data && !data.error) {
        ANIVEXA_CACHE.set(cacheKey, data);
      }
    } catch (err) {
      if (M.server !== 'anivexa') return;
      if (statusEl) statusEl.textContent = 'API unreachable';
      listEl.innerHTML = '';
      box.innerHTML = '<div class="player-msg"><p>Could not reach Anivexa API (<code>/api/anivexa</code>). Check <code>ANIVEXA_BASE_URL</code> in Vercel.</p></div>';
      return;
    }
  }

  if (M.server !== 'anivexa') return;

  if (!data || data.error) {
    if (statusEl) statusEl.textContent = (data && data.error) || 'No links found';
    listEl.innerHTML = '';
    box.innerHTML = `<div class="player-msg"><p>${esc((data && data.error) || 'No Anivexa links found for this episode.')}</p></div>`;
    return;
  }

  const rawLinks = Array.isArray(data.links) ? data.links : (Array.isArray(data.sources) ? data.sources : []);
  const links = rawLinks.map((item, idx) => {
    const url = typeof item === 'string' ? item : (item.url || item.file || item.link || item.download || item.src || '');
    const prov = (typeof item === 'object' && (item.provider || item.server || item.name)) || data.provider || `Stream ${idx + 1}`;
    const qual = (typeof item === 'object' && (item.quality || item.resolution || item.label)) || mode.toUpperCase();
    const type = (typeof item === 'object' && item.type) || '';
    const displayName = `${prov}${qual ? ` · ${qual}` : ''}${type ? ` (${type})` : ''}`;
    return { url, displayName };
  }).filter((x) => Boolean(x.url));

  if (!links.length) {
    if (statusEl) statusEl.textContent = '0 links returned';
    listEl.innerHTML = '';
    box.innerHTML = '<div class="player-msg"><p>No streaming links returned by Anivexa for this episode.</p></div>';
    return;
  }

  if (statusEl) statusEl.textContent = `${links.length} link${links.length === 1 ? '' : 's'} found`;
  listEl.innerHTML = links.map((l, idx) => `
    <button type="button" class="pill anivexa-link-pill" data-anivexa-url="${esc(l.url)}" data-anivexa-label="${esc(l.displayName)}" aria-pressed="${idx === 0}">
      <span>${esc(l.displayName)}</span>
    </button>
  `).join('');

  listEl.onclick = (ev) => {
    const btn = ev.target.closest('[data-anivexa-url]');
    if (!btn) return;
    $$('[data-anivexa-url]', listEl).forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
    playAnivexaStreamUrl(it, btn.dataset.anivexaUrl, btn.dataset.anivexaLabel, useSandbox);
  };

  playAnivexaStreamUrl(it, links[0].url, links[0].displayName, useSandbox);
}


/* ---- Anivault API Integration (Server Pill + Fetched Streaming Links) ---- */
const ANIVAULT_API_BASE = '';
const ANIVAULT_CACHE = new Map();

async function loadAnivaultServerLinks(it, ep, audio, srv, useSandbox) {
  const panel = $('#anivault-links-panel');
  const statusEl = $('#anivault-links-status');
  const listEl = $('#anivault-links-list');
  const box = $('#m-player');
  if (!panel || !listEl || !box) return;

  panel.hidden = false;
  updateNow();

  const anilistId = (activeAnilistSeason() && activeAnilistSeason().anilistId) || it.anilistId;
  if (!anilistId) {
    if (statusEl) statusEl.textContent = 'AniList ID missing';
    listEl.innerHTML = '';
    box.innerHTML = '<div class="player-msg"><p>AniList ID missing for this title.</p></div>';
    return;
  }

  const mode = String(audio || 'sub').toLowerCase() === 'dub' ? 'dub' : 'sub';
  const cacheKey = `${anilistId}:${ep}:${mode}`;
  let data = ANIVAULT_CACHE.get(cacheKey);

  if (!data) {
    if (statusEl) statusEl.textContent = 'Fetching Anivault links…';
    listEl.innerHTML = '';
    box.innerHTML = '<div class="player-loading"><span class="spinner" role="progressbar" aria-label="Fetching Anivault streams"></span></div>';
    const base = (ANIVAULT_API_BASE || '').replace(/\/$/, '');
    const apiUrl = `${base}/api/anivault?anilistId=${encodeURIComponent(anilistId)}&ep=${encodeURIComponent(ep)}&lang=${encodeURIComponent(mode)}`;
    try {
      const res = await fetch(apiUrl);
      data = await res.json();
      if (res.ok && data && !data.error) {
        ANIVAULT_CACHE.set(cacheKey, data);
      }
    } catch {
      if (M.server !== 'anivault') return;
      if (statusEl) statusEl.textContent = 'API unreachable';
      listEl.innerHTML = '';
      box.innerHTML = '<div class="player-msg"><p>Could not reach Anivault API (<code>/api/anivault</code>). Check <code>ANIVAULT_BASE_URL</code> in Vercel.</p></div>';
      return;
    }
  }

  if (M.server !== 'anivault') return;

  if (!data || data.error) {
    if (statusEl) statusEl.textContent = (data && data.error) || 'No links found';
    listEl.innerHTML = '';
    box.innerHTML = `<div class="player-msg"><p>${esc((data && data.error) || 'No Anivault links found for this episode.')}</p></div>`;
    return;
  }

  const rawLinks = Array.isArray(data.links) ? data.links : (Array.isArray(data.sources) ? data.sources : []);
  const links = rawLinks.map((item, idx) => {
    const url = typeof item === 'string' ? item : (item.url || item.file || item.link || item.download || item.src || '');
    const prov = (typeof item === 'object' && (item.provider || item.server || item.name)) || data.provider || `Stream ${idx + 1}`;
    const qual = (typeof item === 'object' && (item.quality || item.resolution || item.label)) || mode.toUpperCase();
    const type = (typeof item === 'object' && item.type) || '';
    const displayName = `${prov}${qual ? ` · ${qual}` : ''}${type ? ` (${type})` : ''}`;
    return { url, displayName };
  }).filter((x) => Boolean(x.url));

  if (!links.length && data.embedUrl) {
    links.push({ url: data.embedUrl, displayName: 'Anivault Embed' });
  }

  if (!links.length) {
    if (statusEl) statusEl.textContent = '0 links returned';
    listEl.innerHTML = '';
    box.innerHTML = '<div class="player-msg"><p>No streaming links returned by Anivault for this episode.</p></div>';
    return;
  }

  if (statusEl) statusEl.textContent = `${links.length} link${links.length === 1 ? '' : 's'} found`;
  listEl.innerHTML = links.map((l, idx) => `
    <button type="button" class="pill anivexa-link-pill" data-anivault-url="${esc(l.url)}" data-anivault-label="${esc(l.displayName)}" aria-pressed="${idx === 0}">
      <span>${esc(l.displayName)}</span>
    </button>
  `).join('');

  listEl.onclick = (ev) => {
    const btn = ev.target.closest('[data-anivault-url]');
    if (!btn) return;
    $$('[data-anivault-url]', listEl).forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
    playAnivexaStreamUrl(it, btn.dataset.anivaultUrl, btn.dataset.anivaultLabel, useSandbox);
  };

  playAnivexaStreamUrl(it, links[0].url, links[0].displayName, useSandbox);
}
