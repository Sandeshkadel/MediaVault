const HOSTS = {
  'mvyoutube.com':'https://www.youtube.com',
  'mvyoutu.be':'https://youtu.be',
  'mvfacebook.com':'https://www.facebook.com',
  'mvfb.watch':'https://fb.watch',
  'mvinstagram.com':'https://www.instagram.com',
  'mvtiktok.com':'https://www.tiktok.com',
  'mvtwitter.com':'https://twitter.com',
  'mvx.com':'https://x.com',
  'mvreddit.com':'https://www.reddit.com',
  'mvpinterest.com':'https://www.pinterest.com',
  'mvvimeo.com':'https://vimeo.com',
  'mvtwitch.com':'https://www.twitch.tv',
  'mvsoundcloud.com':'https://soundcloud.com',
  'mvdailymotion.com':'https://www.dailymotion.com'
};
const PATHS = {
  youtube:'https://www.youtube.com', youtu:'https://youtu.be',
  facebook:'https://www.facebook.com', fb:'https://fb.watch',
  instagram:'https://www.instagram.com', tiktok:'https://www.tiktok.com',
  twitter:'https://twitter.com', x:'https://x.com',
  reddit:'https://www.reddit.com', pinterest:'https://www.pinterest.com',
  vimeo:'https://vimeo.com', twitch:'https://www.twitch.tv',
  soundcloud:'https://soundcloud.com', dailymotion:'https://www.dailymotion.com'
};
function getPlatform(url) {
  const host = new URL(url).hostname.toLowerCase().replace(/^www\./,'');
  if (host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com')) return 'YouTube';
  if (host === 'fb.watch' || host.endsWith('.fb.watch') || host === 'facebook.com' || host.endsWith('.facebook.com')) return 'Facebook';
  if (host === 'instagram.com' || host.endsWith('.instagram.com')) return 'Instagram';
  if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) return 'TikTok';
  if (host === 'x.com' || host === 'twitter.com' || host.endsWith('.twitter.com')) return 'X';
  if (host === 'reddit.com' || host.endsWith('.reddit.com') || host === 'redd.it') return 'Reddit';
  if (host.includes('pinterest.')) return 'Pinterest';
  if (host.includes('vimeo.com')) return 'Vimeo';
  if (host.includes('twitch.tv')) return 'Twitch';
  if (host.includes('soundcloud.com')) return 'SoundCloud';
  if (host.includes('dailymotion.com')) return 'Dailymotion';
  return 'Supported media';
}
export function resolveMvShortcut(input, fallbackBase = 'https://mediavault-five.vercel.app/') {
  let current;
  try {
    if (input instanceof URL) current = new URL(input.href);
    else {
      const raw = String(input).trim();
      const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) || raw.startsWith('/')
        ? raw
        : 'https://' + raw;
      current = new URL(candidate,fallbackBase);
    }
  } catch { return null; }
  if (current.protocol !== 'https:') return null;
  const host = current.hostname.toLowerCase().replace(/^www\./,'').replace(/\.$/,'');
  const origin = HOSTS[host];
  if (origin) {
    const target = new URL(current.pathname + current.search + current.hash,origin);
    const parts = target.pathname.split('/').filter(Boolean);
    if (origin.includes('youtube.com') && parts.length === 1 && /^[A-Za-z0-9_-]{6,20}$/.test(parts[0])) {
      target.pathname = '/watch'; target.searchParams.set('v',parts[0]);
    }
    return {url:target.toString(),platform:getPlatform(target.toString()),type:'branded-domain'};
  }
  const parts = current.pathname.split('/').filter(Boolean);
  if (parts[0] !== 'mv' || !PATHS[parts[1]]) return null;
  const slug = parts[1], base = PATHS[slug], rest = parts.slice(2);
  let path = rest.length ? '/' + rest.join('/') : '/';
  const idRoute = (slug === 'youtube' || slug === 'youtu') && rest.length === 1 && /^[A-Za-z0-9_-]{6,20}$/.test(rest[0]);
  if (idRoute && slug === 'youtube') path = '/watch';
  const target = new URL(path,base);
  if (idRoute && slug === 'youtube') target.searchParams.set('v',rest[0]);
  for (const [key,value] of current.searchParams.entries()) {
    if (key !== 'v' || !target.searchParams.has('v')) target.searchParams.set(key,value);
  }
  target.hash = current.hash;
  return {url:target.toString(),platform:getPlatform(target.toString()),type:'path-shortcut'};
}
