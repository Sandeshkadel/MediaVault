import { parseYouTubeVideoUrl } from '../lib/youtube-url.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ detail: 'Use POST to analyze a media URL.' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = null; }
  }

  const parsed = parseYouTubeVideoUrl(body?.url);
  if (!parsed) {
    return res.status(422).json({
      detail: 'The hosted analyzer currently supports YouTube video, Shorts and short links. Other platforms need the separate MediaVault worker.',
      code: 'PLATFORM_WORKER_REQUIRED',
    });
  }

  const endpoint = new URL('https://www.youtube.com/oembed');
  endpoint.searchParams.set('url', parsed.canonicalUrl);
  endpoint.searchParams.set('format', 'json');

  try {
    const upstream = await fetch(endpoint, {
      headers: { 'Accept': 'application/json', 'User-Agent': 'MediaVault/1.2 (+https://mediavault-five.vercel.app)' },
      signal: AbortSignal.timeout(8000),
    });

    if (!upstream.ok) {
      return res.status(422).json({
        detail: 'YouTube did not return public preview information for this video. Check that the video is available to everyone and try again.',
        code: 'YOUTUBE_PREVIEW_UNAVAILABLE',
      });
    }

    const metadata = await upstream.json();
    if (!metadata?.title || !metadata?.author_name) {
      return res.status(422).json({
        detail: 'YouTube returned incomplete preview information for this link.',
        code: 'YOUTUBE_METADATA_INCOMPLETE',
      });
    }

    const thumbnail = typeof metadata.thumbnail_url === 'string'
      && metadata.thumbnail_url.startsWith('https://')
      && new URL(metadata.thumbnail_url).hostname === 'i.ytimg.com'
      ? metadata.thumbnail_url
      : null;

    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
    return res.status(200).json({
      id: parsed.id,
      title: metadata.title,
      uploader: metadata.author_name,
      duration: null,
      thumbnail,
      width: null,
      height: null,
      webpage_url: parsed.canonicalUrl,
      formats: [],
      download_supported: false,
      analysis_mode: 'youtube-oembed-preview',
      download_message: 'The YouTube link is recognized and its public preview has loaded. Video downloading is not enabled on this hosted deployment until the separate MediaVault worker is deployed and connected.',
    });
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    return res.status(502).json({
      detail: timedOut
        ? 'YouTube took too long to respond. Please try again.'
        : 'MediaVault could not reach YouTube preview services. Please try again in a moment.',
      code: 'YOUTUBE_PREVIEW_REQUEST_FAILED',
    });
  }
}
