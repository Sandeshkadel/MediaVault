import { addHistoryEntry, clearHistory, getHistory, isHistoryPersistent } from './history.js';
import { resolveMvShortcut } from './mv-shortcuts.js';

const $ = (id) => document.getElementById(id);
const state = { platform: 'all', info: null, mediaType: 'video', downloadActive: false };
const titles = {
  all: ['Video Downloader', 'Video downloader'],
  YouTube: ['YouTube Video Downloader', 'YouTube video downloader'],
  Facebook: ['Facebook Video Downloader', 'Facebook video downloader'],
  Instagram: ['Instagram Reels Downloader', 'Instagram reels downloader'],
  TikTok: ['TikTok Video Downloader', 'TikTok video downloader']
};

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}
function normalizeInput(raw) {
  let value = String(raw || '').trim();
  if (!value) return '';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) value = 'https://' + value.replace(/^\/+/, '');
  return value;
}

function detectPlatform(raw) {
  try {
    const host = new URL(raw).hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com')) return 'YouTube';
    if (host === 'fb.watch' || host.endsWith('.fb.watch') || host === 'facebook.com' || host.endsWith('.facebook.com')) return 'Facebook';
    if (host === 'instagram.com' || host.endsWith('.instagram.com')) return 'Instagram';
    if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) return 'TikTok';
    if (host === 'x.com' || host.endsWith('.x.com') || host === 'twitter.com' || host.endsWith('.twitter.com')) return 'X';
    if (host === 'reddit.com' || host.endsWith('.reddit.com') || host === 'redd.it') return 'Reddit';
    if (host.includes('pinterest.')) return 'Pinterest';
    if (host === 'vimeo.com' || host.endsWith('.vimeo.com')) return 'Vimeo';
    if (host.includes('twitch.tv')) return 'Twitch';
    if (host.includes('soundcloud.com')) return 'SoundCloud';
    if (host.includes('dailymotion.com')) return 'Dailymotion';
    return 'Supported media';
  } catch { return ''; }
}
function bytes(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 'Size unavailable';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = n, i = 0;
  while (size >= 1024 && i < units.length - 1) { size /= 1024; i++; }
  return size.toFixed(i ? 1 : 0) + ' ' + units[i];
}
function duration(seconds) {
  if (!Number.isFinite(Number(seconds)) || Number(seconds) <= 0) return 'Duration unavailable';
  const t = Math.floor(Number(seconds)), h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
  return h ? [h,m,s].map((n) => String(n).padStart(2,'0')).join(':') : [m,s].map((n) => String(n).padStart(2,'0')).join(':');
}
function filename(title, ext) {
  const base = String(title || 'mediavault-media').normalize('NFKC')
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/\s+/g,' ').trim()
    .replace(/[. ]+$/g,'').slice(0,120) || 'mediavault-media';
  return base + '.' + String(ext || 'bin').replace(/[^a-z0-9]/gi,'').slice(0,8);
}
function toast(message) {
  const node = $('toast');
  node.textContent = message;
  node.classList.add('is-visible');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => node.classList.remove('is-visible'), 3500);
}
function showError(message) {
  const node = $('form-error');
  node.hidden = false;
  node.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v4m0 4h.01"/></svg><span>' + escapeHTML(message) + '</span>';
}
function clearError() { $('form-error').hidden = true; $('form-error').textContent = ''; }
function setBusy(on) {
  const button = $('analyze-button');
  button.disabled = on;
  button.classList.toggle('is-loading', on);
  button.querySelector('.button-label').textContent = on ? 'Analyzing media…' : 'Analyze link';
}
function setPlatform(platform) {
  state.platform = platform || 'all';
  document.querySelectorAll('[data-platform]').forEach((b) => b.classList.toggle('is-active', b.dataset.platform === state.platform));
  const current = titles[state.platform] || titles.all;
  $('page-title').textContent = current[0];
  $('breadcrumb-current').textContent = current[1];
}
function formatsFor(type = state.mediaType) {
  return (Array.isArray(state.info?.formats) ? state.info.formats : []).filter((f) => {
    if (!f.download_url || !f.format_id || !f.ext) return false;
    // To avoid offering silent video files, only complete single-file A/V streams appear here.
    return type === 'video' ? Boolean(f.has_video && f.has_audio) : Boolean(f.has_audio && !f.has_video);
  });
}
function selectedFormat() {
  const id = $('quality-select').value, ext = $('format-select').value;
  return formatsFor().find((f) => String(f.format_id) === String(id) && f.ext === ext) || null;
}
function updateAvailability() {
  $('download-button').disabled = !selectedFormat() || !state.info?.download_supported
    || !$('permission-check').checked || state.downloadActive;
}
function updateEstimate() {
  const f = selectedFormat();
  $('estimated-size').textContent = f?.filesize ? bytes(f.filesize) : 'Size unavailable';
  $('estimate-note').textContent = f?.filesize ? 'Source-provided estimate' : 'The source did not provide file size';
}
function populateQuality() {
  const select = $('quality-select'), ext = $('format-select').value;
  const options = formatsFor().filter((f) => f.ext === ext).sort((a,b) =>
    state.mediaType === 'video'
      ? Number(b.height || 0) - Number(a.height || 0)
      : Number(b.abr || 0) - Number(a.abr || 0)
  );
  select.innerHTML = options.map((f) => {
    const label = state.mediaType === 'video'
      ? (f.height ? f.height + 'p' : 'Video')
      : (f.format_note || 'Audio');
    return '<option value="' + escapeHTML(f.format_id) + '">' + escapeHTML(label + (f.filesize ? ' · ' + bytes(f.filesize) : '')) + '</option>';
  }).join('');
  select.disabled = !options.length;
  $('quality-help').textContent = options.length
    ? (state.mediaType === 'video' ? 'Complete video files with sound' : 'Audio-only source formats')
    : 'No direct single-file format is available';
  updateEstimate();
  updateAvailability();
}
function populateFormats() {
  const select = $('format-select'), formats = formatsFor();
  const preferred = ['mp4','webm','m4a','mp3','aac','opus'];
  const exts = [...new Set(formats.map((f) => f.ext))].sort((a,b) =>
    (preferred.indexOf(a) < 0 ? 99 : preferred.indexOf(a)) - (preferred.indexOf(b) < 0 ? 99 : preferred.indexOf(b))
    || a.localeCompare(b)
  );
  const old = select.value;
  select.innerHTML = exts.map((ext) => '<option value="' + escapeHTML(ext) + '">' + escapeHTML(ext.toUpperCase()) + '</option>').join('');
  if (exts.includes(old)) select.value = old;
  select.disabled = !exts.length;
  $('format-help').textContent = exts.length ? 'Single-file formats offered by the source' : 'No compatible direct format';
  populateQuality();
}
function renderResult(info) {
  state.info = info;
  $('media-platform').textContent = detectPlatform(info.webpage_url || $('media-url').value) || 'Media';
  $('media-title').textContent = info.title || 'Untitled media';
  $('media-creator').textContent = info.uploader || 'Creator unavailable';
  $('media-duration').textContent = duration(info.duration);
  const width = Number(info.width || 0), height = Number(info.height || 0);
  $('media-dimensions').textContent = width && height ? width + ' × ' + height : 'Resolution depends on source formats';
  $('media-source').textContent = info.webpage_url || '';
  const img = $('media-thumbnail');
  if (info.thumbnail && /^https:\/\//i.test(info.thumbnail)) {
    img.src = info.thumbnail; img.hidden = false; $('thumbnail-empty').hidden = true;
  } else {
    img.removeAttribute('src'); img.hidden = true; $('thumbnail-empty').hidden = false;
  }
  $('thumbnail-wrap').classList.toggle('is-portrait', height > width && width > 0);
  $('result-card').hidden = false;
  $('permission-check').checked = false;
  $('download-progress').hidden = true;
  $('progress-fill').style.width = '0%';

  const videoCount = formatsFor('video').length, audioCount = formatsFor('audio').length;
  document.querySelectorAll('.media-type-tab').forEach((b) => {
    const count = b.dataset.type === 'video' ? videoCount : audioCount;
    b.disabled = count === 0;
    b.title = count ? '' : 'The source has no compatible single-file format';
  });
  state.mediaType = videoCount ? 'video' : 'audio';
  document.querySelectorAll('.media-type-tab').forEach((b) => {
    const active = b.dataset.type === state.mediaType;
    b.classList.toggle('is-selected', active);
    b.setAttribute('aria-selected', String(active));
  });
  const note = $('analysis-notice');
  note.hidden = false;
  const resultStatus = document.querySelector('.result-status');
  if (resultStatus) {
    resultStatus.innerHTML = '<span class="status-dot"></span> ' + (info.download_supported ? 'Analyzed' : 'Preview only');
  }
  note.textContent = info.formats?.length
    ? 'Direct-to-device delivery is enabled. MediaVault resolves the source format, then your browser receives the file from the original platform/CDN. MediaVault does not download, proxy or store media bytes.'
    : (info.download_message || 'The source did not expose a compatible single-file download. MediaVault will not proxy or store this media.');
  $('download-button').querySelector('span').textContent = info.download_supported
    ? 'Download directly to device'
    : 'Download unavailable for this link';
  populateFormats();
  $('result-card').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'nearest'});
}
async function analyze(raw) {
  clearError();
  const candidate = normalizeInput(raw);
  if (!candidate) { showError('Paste a media URL to continue.'); $('media-url').focus(); return; }
  let parsed;
  try { parsed = new URL(candidate); } catch { showError('Enter a complete, valid HTTPS URL.'); return; }
  if (parsed.protocol !== 'https:') { showError('Only secure HTTPS links are accepted.'); return; }
  const shortcut = resolveMvShortcut(candidate);
  const sourceUrl = shortcut?.url || candidate;
  const platform = shortcut?.platform || detectPlatform(sourceUrl);
  if (state.platform !== 'all' && state.platform !== platform) {
    showError('This link is from ' + (platform || 'an unsupported platform') + '. Select its platform or choose All platforms.');
    return;
  }
  if (shortcut) $('platform-hint').textContent = 'MV shortcut recognized. Resolving the original ' + platform + ' link.';
  setBusy(true);
  $('result-card').hidden = true;
  try {
    const response = await fetch('/api/info', {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      cache:'no-store',
      body:JSON.stringify({url:sourceUrl})
    });
    if (!response.ok) {
      let message = 'The media source could not be analyzed.';
      try { message = (await response.json()).detail || message; } catch {}
      throw new Error(message);
    }
    renderResult(await response.json());
  } catch (error) {
    showError(error instanceof Error ? error.message : 'Unable to analyze this media link.');
  } finally { setBusy(false); }
}
function showProgress(message) {
  $('download-progress').hidden = false;
  $('progress-label').textContent = message;
}
function updateProgress(loaded, total, startedAt) {
  const percent = total > 0 ? Math.min(100, Math.round(loaded / total * 100)) : null;
  $('progress-value').textContent = percent === null ? bytes(loaded) : percent + '%';
  $('progress-fill').style.width = percent === null ? '100%' : percent + '%';
  $('progress-track').classList.toggle('is-indeterminate', percent === null);
  $('progress-bytes').textContent = bytes(loaded) + (total ? ' of ' + bytes(total) : ' saved');
  $('progress-speed').textContent = bytes(loaded / Math.max(.1,(Date.now()-startedAt)/1000)) + '/s';
}
async function saveDirectToDevice(url, name, kind) {
  if (typeof window.showSaveFilePicker !== 'function') return false;
  let handle;
  try {
    handle = await window.showSaveFilePicker({
      suggestedName:name,
      types:[{description:kind === 'audio' ? 'Audio file' : 'Video file',
        accept:{[kind === 'audio' ? 'audio/*' : 'video/*']:['.' + name.split('.').pop()]}}]
    });
  } catch (e) {
    if (e?.name === 'AbortError') return 'cancelled';
    return false;
  }
  let writable;
  try {
    showProgress('Connecting directly to the source…');
    const response = await fetch(url,{mode:'cors',credentials:'omit',cache:'no-store',redirect:'follow'});
    if (!response.ok || !response.body || response.type === 'opaque') throw new Error('The source blocks browser streaming.');
    writable = await handle.createWritable();
    const reader = response.body.getReader();
    const total = Number(response.headers.get('content-length')) || 0;
    const started = Date.now();
    let loaded = 0;
    showProgress('Receiving directly from the source…');
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      await writable.write(value);
      loaded += value.byteLength;
      updateProgress(loaded,total,started);
    }
    await writable.close();
    $('progress-label').textContent = 'Saved directly to your device';
    $('progress-value').textContent = '100%';
    $('progress-fill').style.width = '100%';
    $('progress-bytes').textContent = bytes(loaded) + ' saved';
    $('progress-speed').textContent = '';
    return true;
  } catch {
    try { if (writable) await writable.abort(); } catch {}
    return false;
  }
}
function startBrowserDownload(url) {
  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
}
async function recordHistory(format,status) {
  try {
    await addHistoryEntry({
      title:state.info?.title,
      sourceUrl:state.info?.webpage_url,
      platform:detectPlatform(state.info?.webpage_url || '') || 'Media',
      uploader:state.info?.uploader,
      extension:format.ext,
      quality:state.mediaType === 'video' ? (format.height ? format.height + 'p' : 'Video') : (format.format_note || 'Audio'),
      fileSize:format.filesize,
      status
    });
    await refreshHistory();
  } catch { toast('The download started, but local history could not be saved.'); }
}
async function downloadFile() {
  const format = selectedFormat();
  if (!format || !state.info || !$('permission-check').checked || state.downloadActive) return;

  clearError();
  state.downloadActive = true;
  updateAvailability();
  $('download-progress').hidden = true;

  const url = format.download_url;
  const name = filename(state.info.title,format.ext);
  const kind = state.mediaType;
  const hasSavePicker = typeof window.showSaveFilePicker === 'function';

  // On browsers without a Save dialog API, navigate to the direct-source
  // ticket synchronously inside the click handler so popup blockers do not
  // suppress the download. The ticket endpoint only redirects to the CDN.
  if (!hasSavePicker) {
    startBrowserDownload(url);
    showProgress('Direct source download opened in your browser');
    $('progress-value').textContent = 'Started';
    $('progress-fill').style.width = '100%';
    $('progress-bytes').textContent = 'The source sends the media directly to your browser';
    $('progress-speed').textContent = '';
    await recordHistory(format,'Download opened');
    state.downloadActive = false;
    updateAvailability();
    toast('Your browser opened the source download. The browser controls the final save.');
    return;
  }

  // Pre-open a fallback tab while user activation is still available. If the
  // source allows CORS, the native Save dialog streams CDN bytes directly to
  // the user's selected file. If not, this tab is redirected to the CDN.
  const fallbackTab = window.open('about:blank','_blank');
  try {
    const result = await saveDirectToDevice(url,name,kind);
    if (result === 'cancelled') {
      if (fallbackTab && !fallbackTab.closed) fallbackTab.close();
      return;
    }
    if (result === true) {
      if (fallbackTab && !fallbackTab.closed) fallbackTab.close();
      await recordHistory(format,'Saved to device');
      toast('Saved directly to your device.');
      return;
    }

    await recordHistory(format,'Download opened');
    if (fallbackTab && !fallbackTab.closed) {
      fallbackTab.opener = null;
      fallbackTab.location.replace(url);
      showProgress('Direct source download opened in your browser');
      $('progress-value').textContent = 'Started';
      $('progress-fill').style.width = '100%';
      $('progress-bytes').textContent = 'The source sends the media directly to your browser';
      $('progress-speed').textContent = '';
      toast('The source download opened in a new tab.');
    } else {
      // Popup was blocked. Navigate this tab only as a last resort.
      window.location.assign(url);
    }
  } catch (error) {
    if (fallbackTab && !fallbackTab.closed) fallbackTab.close();
    showError(error instanceof Error ? error.message : 'Could not start this direct download.');
  } finally {
    state.downloadActive = false;
    updateAvailability();
  }
}
async function refreshHistory() {
  try {
    const items = await getHistory(25);
    $('clear-history').disabled = !items.length;
    $('history-list').innerHTML = items.length ? items.map((item) => {
      const info = [item.platform,item.quality,item.extension ? String(item.extension).toUpperCase() : '',item.file_size ? bytes(item.file_size) : ''].filter(Boolean).join(' · ');
      return '<article class="history-row"><div class="history-file-icon">↧</div><div class="history-entry-main"><strong>'
        + escapeHTML(item.title) + '</strong><span>' + escapeHTML(info) + '</span><small>'
        + escapeHTML(new Date(Number(item.created_at)).toLocaleString()) + '</small></div><span class="history-status">'
        + escapeHTML(item.status) + '</span></article>';
    }).join('') : '<div class="history-empty"><span class="history-empty-icon">↧</span><strong>No recent activity</strong><p>Only activity details are saved in this browser. Media files are never saved here.</p></div>';
  } catch {
    $('history-list').innerHTML = '<div class="history-empty"><strong>Local history is unavailable</strong><p>Your browser may block local IndexedDB storage.</p></div>';
    $('clear-history').disabled = true;
  }
}
function init() {
  $('year').textContent = new Date().getFullYear();
  $('media-url').addEventListener('input',() => {
    const value = $('media-url').value;
    $('clear-url').hidden = !value;
    clearError();
    const normalized = normalizeInput(value);
    const shortcut = resolveMvShortcut(normalized);
    const platform = shortcut?.platform || detectPlatform(normalized);
    $('platform-hint').textContent = platform ? (shortcut ? 'MV shortcut detected for ' : 'Detected platform: ') + platform : 'Supports links from configured public media platforms.';
  });
  $('clear-url').addEventListener('click',() => {
    $('media-url').value = ''; $('clear-url').hidden = true; $('result-card').hidden = true; state.info = null; clearError(); updateAvailability();
  });
  $('paste-url').addEventListener('click',async () => {
    try {
      const value = await navigator.clipboard.readText();
      if (!value) return toast('Your clipboard is empty.');
      $('media-url').value = value.trim(); $('media-url').dispatchEvent(new Event('input')); $('media-url').focus();
    } catch { toast('Clipboard unavailable. Paste using Ctrl+V.'); }
  });
  $('analyze-form').addEventListener('submit',(event) => { event.preventDefault(); analyze($('media-url').value); });
  $('permission-check').addEventListener('change',updateAvailability);
  $('download-button').addEventListener('click',downloadFile);
  $('quality-select').addEventListener('change',updateEstimate);
  $('format-select').addEventListener('change',populateQuality);
  document.querySelectorAll('[data-platform]').forEach((button) => button.addEventListener('click',() => {
    setPlatform(button.dataset.platform);
    $('mobile-nav').classList.remove('is-open');
    $('mobile-menu').setAttribute('aria-expanded','false');
    if ($('media-url').value.trim()) {
      const shortcut = resolveMvShortcut(normalizeInput($('media-url').value));
      const platform = shortcut?.platform || detectPlatform($('media-url').value);
      if (button.dataset.platform === 'all' || platform === button.dataset.platform) analyze($('media-url').value);
    }
  }));
  document.querySelectorAll('.media-type-tab').forEach((button) => button.addEventListener('click',() => setMediaType(button.dataset.type)));
  $('mobile-menu').addEventListener('click',() => {
    const open = $('mobile-nav').classList.toggle('is-open');
    $('mobile-menu').setAttribute('aria-expanded',String(open));
  });
  $('clear-history').addEventListener('click',async () => {
    if (!confirm('Clear the activity saved on this device?')) return;
    try { await clearHistory(); await refreshHistory(); toast('Local history cleared.'); }
    catch { toast('Could not clear local history.'); }
  });
  const params = new URLSearchParams(location.search);
  const shortcut = resolveMvShortcut(location.href);
  const incoming = shortcut?.url || params.get('url');
  $('media-url').value = incoming || '';
  $('clear-url').hidden = !incoming;
  if (shortcut) setPlatform(shortcut.platform);
  if (incoming) {
    $('platform-hint').textContent = shortcut ? 'MV shortcut recognized. Original ' + shortcut.platform + ' URL reconstructed.' : (detectPlatform(incoming) || 'Media') + ' link received';
    if (shortcut || params.get('autostart') === 'analyze') analyze(incoming);
  }
  isHistoryPersistent().then((ok) => {
    $('history-storage-note').textContent = ok
      ? 'SQLite activity history is stored only in this browser using IndexedDB. No video/audio bytes are saved.'
      : 'History is session-only because persistent browser storage is unavailable.';
  }).catch(() => { $('history-storage-note').textContent = 'Local history storage is unavailable.'; });
  refreshHistory();
}
document.addEventListener('DOMContentLoaded',init);
