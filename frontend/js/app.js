const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const $ = (id) => document.getElementById(id);
const state = { platform: 'all', info: null, mediaType: 'video', downloadActive: false };
const platformNames = {
  youtube: 'YouTube', youtu: 'YouTube', facebook: 'Facebook', 'fb.watch': 'Facebook',
  instagram: 'Instagram', tiktok: 'TikTok', twitter: 'X', 'x.com': 'X',
  reddit: 'Reddit', vimeo: 'Vimeo', twitch: 'Twitch', pinterest: 'Pinterest',
  dailymotion: 'Dailymotion', linkedin: 'LinkedIn', threads: 'Threads'
};
const platformTitles = {
  all: ['Video Downloader', 'Video downloader'],
  YouTube: ['YouTube Video Downloader', 'YouTube video downloader'],
  Facebook: ['Facebook Video Downloader', 'Facebook video downloader'],
  Instagram: ['Instagram Reels Downloader', 'Instagram reels downloader'],
  TikTok: ['TikTok Video Downloader', 'TikTok video downloader']
};
const supportedHeightPresets = [1080, 720, 480];

function iconMarkup(name) {
  const paths = {
    alert: '<circle cx="12" cy="12" r="9"/><path d="M12 8v4m0 4h.01"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>'
  };
  return '<svg viewBox="0 0 24 24" aria-hidden="true">' + (paths[name] || '') + '</svg>';
}
function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}
function detectPlatform(raw) {
  try {
    const host = new URL(raw).hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'youtu.be' || host.endsWith('youtube.com')) return 'YouTube';
    if (host === 'fb.watch' || host.endsWith('facebook.com')) return 'Facebook';
    if (host.endsWith('instagram.com')) return 'Instagram';
    if (host.endsWith('tiktok.com')) return 'TikTok';
    if (host === 'x.com' || host.endsWith('twitter.com')) return 'X';
    for (const [key, value] of Object.entries(platformNames)) if (host === key || host.endsWith('.' + key)) return value;
    return 'Supported media';
  } catch { return ''; }
}
function prettyBytes(value) {
  if (!Number.isFinite(Number(value)) || Number(value) <= 0) return 'Not available';
  const units = ['B', 'KB', 'MB', 'GB'];
  let size = Number(value), index = 0;
  while (size >= 1024 && index < units.length - 1) { size /= 1024; index++; }
  return size.toFixed(index === 0 ? 0 : 1) + ' ' + units[index];
}
function durationText(seconds) {
  if (!Number.isFinite(Number(seconds)) || Number(seconds) <= 0) return 'Duration unavailable';
  const total = Math.floor(Number(seconds));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  return h ? [h,m,s].map((v) => String(v).padStart(2, '0')).join(':') : [m,s].map((v) => String(v).padStart(2, '0')).join(':');
}
function showError(message) {
  const box = $('form-error');
  box.hidden = false;
  box.innerHTML = iconMarkup('alert') + '<span>' + escapeHTML(message) + '</span>';
}
function clearError() { $('form-error').hidden = true; $('form-error').textContent = ''; }
function setBusy(busy) {
  const button = $('analyze-button');
  button.disabled = busy;
  button.classList.toggle('is-loading', busy);
  button.querySelector('.button-label').textContent = busy ? 'Analyzing media…' : 'Analyze link';
}
function setPlatformContext(platform) {
  state.platform = platform;
  document.querySelectorAll('[data-platform]').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.platform === platform);
  });
  const title = platformTitles[platform] || platformTitles.all;
  $('page-title').textContent = title[0];
  $('breadcrumb-current').textContent = title[1];
}
function populateQuality() {
  const select = $('quality-select');
  const info = state.info || {};
  const heights = (info.formats || []).map((format) => Number(format.height)).filter(Number.isFinite);
  const maxHeight = Math.max(0, ...heights);
  const choices = [{ value: 'best', label: 'Best available' }];
  if (!previewOnly && state.mediaType === 'video') {
    for (const height of supportedHeightPresets) {
      if (maxHeight >= height) choices.push({ value: height + 'p', label: height + 'p' });
    }
  } else if (!previewOnly) {
    choices.splice(0, choices.length, { value: 'audio', label: 'Best available audio' });
  }
  select.innerHTML = choices.map((choice) => '<option value="' + choice.value + '">' + choice.label + '</option>').join('');
  $('quality-help').textContent = state.mediaType === 'audio' ? 'Audio quality follows the source stream' : 'Only source-supported presets are shown';
  updateEstimate();
}
function populateFormats() {
  const select = $('format-select');
  const audio = state.mediaType === 'audio';
  const formats = audio ? [{ value: 'mp3', label: 'MP3' }] : [{ value: 'mp4', label: 'MP4' }];
  select.innerHTML = formats.map((format) => '<option value="' + format.value + '">' + format.label + '</option>').join('');
  $('format-help').textContent = audio ? 'Audio extraction uses FFmpeg' : 'MP4 output where supported by source codecs';
}
function estimatedSourceSize() {
  if (!state.info || state.mediaType === 'audio') return null;
  const formats = state.info.formats || [];
  const selected = $('quality-select').value;
  const target = selected === 'best' ? Number.POSITIVE_INFINITY : Number.parseInt(selected, 10);
  const candidates = formats.filter((format) => Number(format.height) > 0 && Number(format.height) <= target && Number(format.filesize) > 0);
  if (!candidates.length) return null;
  candidates.sort((a, b) => Number(b.height || 0) - Number(a.height || 0));
  return Number(candidates[0].filesize);
}
function updateEstimate() {
  const bytes = estimatedSourceSize();
  $('estimated-size').textContent = bytes ? prettyBytes(bytes) : 'Not available';
  $('estimate-note').textContent = bytes ? 'Approximate source format size' : 'Source did not provide a reliable size';
}
function renderResult(info) {
  state.info = info;
  const platform = detectPlatform(info.webpage_url || $('media-url').value) || 'Media';
  $('media-platform').textContent = platform;
  $('media-title').textContent = info.title || 'Untitled media';
  $('media-creator').textContent = info.uploader || 'Creator unavailable';
  $('media-duration').textContent = durationText(info.duration);
  const width = Number(info.width || 0), height = Number(info.height || 0);
  $('media-dimensions').textContent = width && height ? width + ' × ' + height : 'Source quality varies';
  $('media-source').textContent = info.webpage_url || '';
  const image = $('media-thumbnail');
  const placeholder = $('thumbnail-empty');
  if (info.thumbnail) {
    image.src = info.thumbnail;
    image.hidden = false;
    placeholder.hidden = true;
  } else {
    image.removeAttribute('src');
    image.hidden = true;
    placeholder.hidden = false;
  }
  $('thumbnail-wrap').classList.toggle('is-portrait', height > width && width > 0);
  $('result-card').hidden = false;
  $('permission-check').checked = false;
  $('download-button').disabled = true;
  document.querySelectorAll('.media-type-tab').forEach((button) => {
    button.classList.toggle('is-selected', button.dataset.type === 'video');
    button.setAttribute('aria-selected', button.dataset.type === 'video' ? 'true' : 'false');
  });
  state.mediaType = 'video';
  populateFormats();
  populateQuality();
  $('result-card').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' });
}
async function analyze(raw) {
  clearError();
  const candidate = raw.trim();
  if (!candidate) { showError('Paste a media URL to continue.'); $('media-url').focus(); return; }
  let parsed;
  try { parsed = new URL(candidate); } catch { showError('Enter a complete, valid media URL.'); return; }
  if (parsed.protocol !== 'https:') { showError('Only secure HTTPS links are accepted.'); return; }
  const platform = detectPlatform(candidate);
  if (state.platform !== 'all' && platform !== state.platform) {
    showError('This link is from ' + (platform || 'an unsupported site') + '. Select the matching platform or use All platforms.');
    return;
  }
  setBusy(true);
  try {
    const response = await fetch(API_BASE + '/api/info', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: candidate })
    });
    if (!response.ok) {
      let message = 'The media source could not be analyzed.';
      try { const body = await response.json(); message = body.detail || message; } catch {}
      throw new Error(message);
    }
    const result = await response.json();
    renderResult(result);
  } catch (error) {
    showError(error instanceof Error ? error.message : 'Unable to analyze this link. Please try again.');
  } finally { setBusy(false); }
}
function setProgress(loaded, total, startedAt) {
  const percent = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : null;
  $('progress-value').textContent = percent === null ? prettyBytes(loaded) : percent + '%';
  $('progress-fill').style.width = percent === null ? '100%' : percent + '%';
  $('progress-track').classList.toggle('is-indeterminate', percent === null);
  $('progress-bytes').textContent = prettyBytes(loaded) + (total > 0 ? ' of ' + prettyBytes(total) : ' received');
  const seconds = Math.max(.1, (Date.now() - startedAt) / 1000);
  $('progress-speed').textContent = prettyBytes(loaded / seconds) + '/s';
}
async function downloadFile() {
  if (!state.info || !$('permission-check').checked || state.downloadActive) return;
  clearError();
  state.downloadActive = true;
  $('download-button').disabled = true;
  $('download-button').classList.add('is-loading');
  $('download-progress').hidden = false;
  $('progress-label').textContent = 'Preparing permitted media…';
  $('progress-value').textContent = '—';
  $('progress-fill').style.width = '0%';
  const startedAt = Date.now();
  try {
    const requestedQuality = state.mediaType === 'audio' ? 'audio' : $('quality-select').value;
    const response = await fetch(API_BASE + '/api/download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: state.info.webpage_url || $('media-url').value.trim(),
        quality: requestedQuality,
        rights_acknowledged: true
      })
    });
    if (!response.ok) {
      let message = 'The download could not be prepared.';
      try { const result = await response.json(); message = result.detail || message; } catch {}
      throw new Error(message);
    }
    const total = Number(response.headers.get('content-length')) || 0;
    const disposition = response.headers.get('content-disposition') || '';
    const encoded = disposition.match(/filename\*=UTF-8''([^;]+)/i);
    const quoted = disposition.match(/filename="?([^";]+)"?/i);
    let filename = encoded ? decodeURIComponent(encoded[1]) : (quoted ? quoted[1] : 'mediavault-file.' + (state.mediaType === 'audio' ? 'mp3' : 'mp4'));
    const chunks = [];
    let loaded = 0;
    if (response.body) {
      const reader = response.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loaded += value.byteLength;
        $('progress-label').textContent = 'Receiving file…';
        setProgress(loaded, total, startedAt);
      }
    } else {
      const blob = await response.blob();
      chunks.push(blob);
      loaded = blob.size;
      setProgress(loaded, total || blob.size, startedAt);
    }
    const blob = new Blob(chunks, { type: response.headers.get('content-type') || 'application/octet-stream' });
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(objectUrl);
    $('progress-label').textContent = 'File ready in your browser downloads';
    $('progress-value').textContent = '100%';
    $('progress-fill').style.width = '100%';
    $('progress-bytes').textContent = prettyBytes(blob.size) + ' received';
    $('progress-speed').textContent = '';
    toast('Your file is ready to save.');
  } catch (error) {
    $('progress-label').textContent = 'Download could not be completed';
    $('progress-value').textContent = 'Error';
    showError(error instanceof Error ? error.message : 'The download failed. Please try again.');
  } finally {
    state.downloadActive = false;
    $('download-button').classList.remove('is-loading');
    $('download-button').disabled = !$('permission-check').checked;
  }
}
let toastTimer;
function toast(message) {
  const element = $('toast');
  element.textContent = message;
  element.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove('is-visible'), 3000);
}
function setMediaType(type) {
  state.mediaType = type;
  document.querySelectorAll('.media-type-tab').forEach((button) => {
    const selected = button.dataset.type === type;
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-selected', selected ? 'true' : 'false');
  });
  populateFormats();
  populateQuality();
  updateDownloadAvailability();
}
function init() {
  $('year').textContent = new Date().getFullYear();
  $('media-url').addEventListener('input', () => {
    $('clear-url').hidden = !$('media-url').value;
    clearError();
    const platform = detectPlatform($('media-url').value);
    $('platform-hint').textContent = platform ? 'Detected platform: ' + platform : 'Supports links from configured public media platforms.';
  });
  $('clear-url').addEventListener('click', () => {
    $('media-url').value = '';
    $('clear-url').hidden = true;
    $('media-url').focus();
    $('result-card').hidden = true;
    state.info = null;
    clearError();
  });
  $('paste-url').addEventListener('click', async () => {
    try {
      const value = await navigator.clipboard.readText();
      if (!value) return toast('Your clipboard is empty.');
      $('media-url').value = value.trim();
      $('media-url').dispatchEvent(new Event('input'));
      $('media-url').focus();
    } catch { toast('Clipboard access unavailable. Paste with Ctrl+V.'); }
  });
  $('analyze-form').addEventListener('submit', (event) => { event.preventDefault(); analyze($('media-url').value); });
  $('permission-check').addEventListener('change', (event) => { $('download-button').disabled = !event.target.checked || state.downloadActive; });
  $('download-button').addEventListener('click', downloadFile);
  $('quality-select').addEventListener('change', updateEstimate);
  document.querySelectorAll('[data-platform]').forEach((button) => {
    button.addEventListener('click', () => {
      setPlatformContext(button.dataset.platform);
      $('mobile-nav').classList.remove('is-open');
      $('mobile-menu').setAttribute('aria-expanded', 'false');
      if ($('media-url').value.trim()) {
        const detected = detectPlatform($('media-url').value);
        if (button.dataset.platform === 'all' || detected === button.dataset.platform) analyze($('media-url').value);
      }
    });
  });
  document.querySelectorAll('.media-type-tab').forEach((button) => button.addEventListener('click', () => setMediaType(button.dataset.type)));
  $('mobile-menu').addEventListener('click', () => {
    const open = $('mobile-nav').classList.toggle('is-open');
    $('mobile-menu').setAttribute('aria-expanded', String(open));
  });

  const params = new URLSearchParams(location.search);
  const incoming = params.get('url');
  $('media-url').value = incoming || '';
  $('clear-url').hidden = !incoming;
  if (incoming) {
    $('platform-hint').textContent = (detectPlatform(incoming) || 'Media') + ' link received';
    if (params.get('autostart') === 'analyze') {
      const candidate = incoming;
      history.replaceState({}, '', location.pathname);
      analyze(candidate);
    }
  }
}
document.addEventListener('DOMContentLoaded', init);
