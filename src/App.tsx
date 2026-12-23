import { useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDownToLine, ArrowRight, AudioLines, BadgeCheck, Check, ChevronDown,
  CircleHelp, Clipboard, CloudDownload, FileVideo, Film, Link2, LoaderCircle,
  LockKeyhole, Menu, Music2, ScanSearch, ShieldCheck, Sparkles,
} from 'lucide-react';

type Quality = 'best' | '1080p' | '720p' | '480p' | 'audio';
type MediaInfo = {
  id: string;
  title: string;
  uploader?: string;
  duration?: number;
  thumbnail?: string;
  webpage_url: string;
  formats?: Array<{ format_id: string; ext?: string; height?: number; filesize?: number }>;
};

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');
const platforms = [
  { name: 'YouTube', note: 'Videos & Shorts', mark: 'YT', style: 'youtube' },
  { name: 'Instagram', note: 'Reels & posts', mark: 'IG', style: 'instagram' },
  { name: 'TikTok', note: 'Public videos', mark: 'TK', style: 'tiktok' },
  { name: 'Facebook', note: 'Public videos', mark: 'f', style: 'facebook' },
  { name: 'X', note: 'Public posts', mark: '𝕏', style: 'x' },
  { name: 'Reddit', note: 'Hosted videos', mark: 'r/', style: 'reddit' },
];

function detectPlatform(raw: string) {
  try {
    const host = new URL(raw).hostname.replace(/^www\./, '').toLowerCase();
    if (host.includes('youtube.com') || host === 'youtu.be') return 'YouTube';
    if (host.includes('instagram.com')) return 'Instagram';
    if (host.includes('tiktok.com')) return 'TikTok';
    if (host.includes('facebook.com') || host === 'fb.watch') return 'Facebook';
    if (host === 'x.com' || host.includes('twitter.com')) return 'X';
    if (host.includes('reddit.com') || host === 'redd.it' || host === 'v.redd.it') return 'Reddit';
    if (host.includes('pinterest.')) return 'Pinterest';
    if (host.includes('vimeo.com')) return 'Vimeo';
    if (host.includes('twitch.tv')) return 'Twitch';
    return 'Supported media site';
  } catch {
    return '';
  }
}

function formatDuration(seconds?: number) {
  if (!seconds || !Number.isFinite(seconds)) return '—';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return mins > 59
    ? `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
    : `${mins}:${String(secs).padStart(2, '0')}`;
}

async function readError(response: Response) {
  try {
    const body = await response.json();
    return body.detail || body.message || 'Something went wrong. Please try again.';
  } catch {
    return 'The media service could not complete the request. Please try again.';
  }
}

export default function App() {
  const [url, setUrl] = useState('');
  const [quality, setQuality] = useState<Quality>('best');
  const [info, setInfo] = useState<MediaInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [error, setError] = useState('');
  const [mobileMenu, setMobileMenu] = useState(false);
  const provider = useMemo(() => detectPlatform(url.trim()), [url]);

  const qualityOptions: Array<{ value: Quality; title: string; sub: string }> = [
    { value: 'best', title: 'Best available', sub: 'Maximum source quality' },
    { value: '1080p', title: '1080p HD', sub: 'Full HD' },
    { value: '720p', title: '720p', sub: 'HD' },
    { value: '480p', title: '480p', sub: 'Smaller file' },
    { value: 'audio', title: 'Audio only', sub: 'MP3 audio' },
  ];

  async function pasteLink() {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setUrl(text.trim());
        setInfo(null);
        setError('');
        setRightsConfirmed(false);
      }
    } catch {
      setError('Clipboard access is unavailable. Paste the link into the field instead.');
    }
  }

  async function inspectLink(event: FormEvent) {
    event.preventDefault();
    setError('');
    setInfo(null);
    setRightsConfirmed(false);
    if (!url.trim()) {
      setError('Add a public media link to continue.');
      return;
    }
    try {
      new URL(url.trim());
    } catch {
      setError('That link does not look valid. Include the full https:// address.');
      return;
    }
    if (!/^https:\/\//i.test(url.trim())) {
      setError('For your safety, only secure HTTPS links are accepted.');
      return;
    }
    setLoading(true);
    try {
      const response = await fetch(`${API_BASE}/api/info`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url.trim() }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as MediaInfo;
      setInfo(data);
      setQuality('best');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not read this media link.';
      setError(API_BASE ? message : 'The download engine is not connected yet. Deploy the MediaVault worker and set VITE_API_BASE_URL in Vercel to enable downloads.');
    } finally {
      setLoading(false);
    }
  }

  async function downloadMedia() {
    if (!info || !rightsConfirmed) return;
    setError('');
    setDownloading(true);
    try {
      const response = await fetch(`${API_BASE}/api/download`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: info.webpage_url, quality, rights_acknowledged: true }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const blob = await response.blob();
      const disposition = response.headers.get('content-disposition') || '';
      const match = disposition.match(/filename\*=UTF-8''([^;]+)|filename="?([^";]+)"?/i);
      const filename = decodeURIComponent(match?.[1] || match?.[2] || 'mediavault-download.mp4');
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The download could not be completed.');
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="site-shell">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="MediaVault home">
          <span className="brand-mark"><span /><span /><span /></span>
          <span>media<span className="brand-light">vault</span><i>.</i></span>
        </a>
        <nav className={`nav-links ${mobileMenu ? 'nav-open' : ''}`}>
          <a href="#platforms" onClick={() => setMobileMenu(false)}>Platforms</a>
          <a href="#how-it-works" onClick={() => setMobileMenu(false)}>How it works</a>
          <a href="#responsible-use" onClick={() => setMobileMenu(false)}>Responsible use</a>
        </nav>
        <div className="header-actions">
          <span className="secure-label"><ShieldCheck size={15} /> Privacy-minded</span>
          <a className="header-cta" href="#downloader">Open downloader <ArrowRight size={15} /></a>
        </div>
        <button className="menu-toggle" onClick={() => setMobileMenu(!mobileMenu)} aria-label="Toggle menu"><Menu size={21} /></button>
      </header>

      <main id="top">
        <section className="hero-section">
          <div className="hero-glow glow-one" />
          <div className="hero-glow glow-two" />
          <div className="hero-copy">
            <div className="eyebrow"><span className="eyebrow-dot" /> ONE LINK. YOUR FORMAT.</div>
            <h1>Your media.<br /><span>Your format.</span></h1>
            <p className="hero-description">A simple place to save public videos and audio you have permission to download. Paste a link, choose quality, and keep what matters.</p>
            <div className="hero-highlights">
              <span><Check size={15} /> Quality options</span>
              <span><Check size={15} /> No account required</span>
              <span><Check size={15} /> Direct file delivery</span>
            </div>
          </div>

          <section className="downloader-card" id="downloader">
            <div className="card-topline">
              <div className="card-heading-icon"><Link2 size={18} /></div>
              <div><h2>Start with a link</h2><p>Paste a public video or post URL below.</p></div>
              <span className="step-chip">01 <span>/ 02</span></span>
            </div>
            <form onSubmit={inspectLink} className="url-form">
              <label className="sr-only" htmlFor="media-url">Media URL</label>
              <div className={`url-input-wrap ${url ? 'has-value' : ''}`}>
                <Link2 size={18} className="input-link-icon" />
                <input id="media-url" value={url} onChange={(e) => { setUrl(e.target.value); setInfo(null); setError(''); }} placeholder="Paste your video link here..." autoComplete="url" />
                <button type="button" className="paste-button" onClick={pasteLink}><Clipboard size={15} /> Paste</button>
              </div>
              {provider && <div className="detected-provider"><span className="provider-live-dot" /> Detected: <strong>{provider}</strong></div>}
              <button className="primary-button" type="submit" disabled={loading || downloading}>
                {loading ? <><LoaderCircle className="spin" size={18} /> Checking link...</> : <><ScanSearch size={18} /> Find available media <ArrowRight size={17} /></>}
              </button>
            </form>

            {error && <div className="error-message" role="alert"><CircleHelp size={17} /> <span>{error}</span></div>}

            {info && (
              <div className="media-result" aria-live="polite">
                <div className="result-preview">
                  {info.thumbnail ? <img src={info.thumbnail} alt="Media thumbnail" /> : <div className="thumbnail-fallback"><FileVideo size={28} /></div>}
                  <span className="duration-pill">{formatDuration(info.duration)}</span>
                </div>
                <div className="result-copy">
                  <span className="result-overline"><BadgeCheck size={14} /> LINK READY · {provider || 'MEDIA'}</span>
                  <h3>{info.title}</h3>
                  <p>{info.uploader || 'Public media'} <span>·</span> {info.formats?.length ?? 0} formats detected</p>
                </div>
                <div className="quality-picker">
                  <label htmlFor="quality">Choose quality</label>
                  <div className="select-wrap"><select id="quality" value={quality} onChange={(e) => setQuality(e.target.value as Quality)}>{qualityOptions.map((option) => <option key={option.value} value={option.value}>{option.title} — {option.sub}</option>)}</select><ChevronDown size={16} /></div>
                </div>
                <label className="rights-check">
                  <input type="checkbox" checked={rightsConfirmed} onChange={(e) => setRightsConfirmed(e.target.checked)} />
                  <span>I own this content or have permission to download it, and I will respect the source platform’s terms.</span>
                </label>
                <button className="download-button" onClick={downloadMedia} disabled={!rightsConfirmed || downloading}>
                  {downloading ? <><LoaderCircle className="spin" size={18} /> Preparing your file...</> : <><ArrowDownToLine size={19} /> Download {quality === 'audio' ? 'audio' : 'video'} <span className="button-arrow"><ArrowRight size={16} /></span></>}
                </button>
                <p className="format-footnote"><LockKeyhole size={13} /> Downloads are processed without asking for your social account password.</p>
              </div>
            )}

            <div className="card-bottom-note"><span className="tiny-shield"><ShieldCheck size={14} /></span> Only use links to content you are authorized to save.</div>
          </section>

          <div className="hero-side-note"><span className="side-note-line" /><span>MADE FOR YOUR MEDIA LIBRARY</span></div>
        </section>

        <section className="platform-section section-wrap" id="platforms">
          <div className="section-heading-row">
            <div><div className="section-kicker">WIDE PLATFORM COVERAGE</div><h2>One tool. Many places.</h2></div>
            <p>Start with a public link from a supported service. Availability depends on each platform and the source media.</p>
          </div>
          <div className="platform-grid">
            {platforms.map((platform) => <div className="platform-item" key={platform.name}>
              <span className={`platform-mark ${platform.style}`}>{platform.mark}</span>
              <span className="platform-text"><strong>{platform.name}</strong><small>{platform.note}</small></span>
              <ArrowRight className="platform-arrow" size={16} />
            </div>)}
          </div>
          <p className="platform-footnote">Also designed to work with other public services supported by the extraction engine. Some links may not be available in every region.</p>
        </section>

        <section className="how-section" id="how-it-works">
          <div className="section-wrap">
            <div className="center-heading"><div className="section-kicker">A BETTER WAY TO SAVE</div><h2>Three steps. No clutter.</h2><p>From a link to a file, keep the process clear and straightforward.</p></div>
            <div className="steps-grid">
              <article className="step-card"><span className="step-number">01</span><div className="step-icon"><Link2 size={21} /></div><h3>Copy a link</h3><p>Copy the URL of a public video or post from a supported platform.</p><div className="step-connector" /></article>
              <article className="step-card"><span className="step-number">02</span><div className="step-icon"><AudioLines size={22} /></div><h3>Choose your quality</h3><p>Review the available media and select the resolution or audio option.</p><div className="step-connector" /></article>
              <article className="step-card"><span className="step-number">03</span><div className="step-icon"><CloudDownload size={22} /></div><h3>Save your file</h3><p>Download the file directly to your device, when the source allows it.</p></article>
            </div>
          </div>
        </section>

        <section className="responsible-section section-wrap" id="responsible-use">
          <div className="responsible-icon"><ShieldCheck size={24} /></div>
          <div className="responsible-copy"><div className="section-kicker">DOWNLOAD RESPONSIBLY</div><h2>Your rights come first.</h2><p>MediaVault is intended for public media you own, created, or are authorized to save. Respect copyrights, privacy, and the terms of each platform. It does not support bypassing DRM, private accounts, paywalls, or login restrictions.</p></div>
          <a href="https://github.com/Sandeshkadel/MediaVault" target="_blank" rel="noreferrer" className="github-link">View project <ArrowRight size={16} /></a>
        </section>
      </main>

      <footer className="footer">
        <a className="brand footer-brand" href="#top"><span className="brand-mark"><span /><span /><span /></span><span>media<span className="brand-light">vault</span><i>.</i></span></a>
        <p>Save what you have the right to keep.</p>
        <div className="footer-meta"><span>© {new Date().getFullYear()} MediaVault</span><span className="footer-dot" /><a href="#responsible-use">Responsible use</a><span className="footer-dot" /><a href="https://github.com/Sandeshkadel/MediaVault" target="_blank" rel="noreferrer">GitHub</a></div>
      </footer>
    </div>
  );
}
