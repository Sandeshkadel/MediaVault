import test from 'node:test';
import assert from 'node:assert/strict';
import { parseYouTubeVideoUrl } from '../lib/youtube-url.js';

test('accepts the supplied youtu.be URL and retains its video ID', () => {
  const result = parseYouTubeVideoUrl('https://youtu.be/l5CpJHVFqaE?si=BO6Ml23UbAWzXuCO');
  assert.equal(result.id, 'l5CpJHVFqaE');
  assert.equal(result.canonicalUrl, 'https://www.youtube.com/watch?v=l5CpJHVFqaE');
});

test('accepts standard YouTube watch URLs', () => {
  const result = parseYouTubeVideoUrl('https://www.youtube.com/watch?v=l5CpJHVFqaE&feature=share');
  assert.equal(result.id, 'l5CpJHVFqaE');
});

test('accepts Shorts and embed URLs', () => {
  assert.equal(parseYouTubeVideoUrl('https://youtube.com/shorts/l5CpJHVFqaE')?.id, 'l5CpJHVFqaE');
  assert.equal(parseYouTubeVideoUrl('https://www.youtube-nocookie.com/embed/l5CpJHVFqaE')?.id, 'l5CpJHVFqaE');
});

test('rejects arbitrary domains and non-HTTPS links', () => {
  assert.equal(parseYouTubeVideoUrl('https://youtube.com.evil.example/watch?v=l5CpJHVFqaE'), null);
  assert.equal(parseYouTubeVideoUrl('http://youtu.be/l5CpJHVFqaE'), null);
  assert.equal(parseYouTubeVideoUrl('https://youtu.be/invalid'), null);
});
