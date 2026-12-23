const VIDEO_ID = /^[A-Za-z0-9_-]{6,20}$/;

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
]);

function isYouTubeHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
  return host === 'youtu.be'
    || [...YOUTUBE_HOSTS].some((domain) => host === domain || host.endsWith('.' + domain));
}

export function parseYouTubeVideoUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' || !isYouTubeHost(parsed.hostname)) return null;
  if (parsed.username || parsed.password || (parsed.port && parsed.port !== '443')) return null;

  const host = parsed.hostname.toLowerCase();
  const segments = parsed.pathname.split('/').filter(Boolean);
  let videoId = null;

  if (host === 'youtu.be') {
    videoId = segments[0] || null;
  } else if (parsed.pathname === '/watch' || parsed.pathname === '/watch/') {
    videoId = parsed.searchParams.get('v');
  } else if (['shorts', 'live', 'embed', 'v'].includes(segments[0])) {
    videoId = segments[1] || null;
  }

  if (!videoId || !VIDEO_ID.test(videoId)) return null;

  const canonicalUrl = new URL('https://www.youtube.com/watch');
  canonicalUrl.searchParams.set('v', videoId);

  return {
    id: videoId,
    canonicalUrl: canonicalUrl.toString(),
    sourceUrl: parsed.toString(),
  };
}
