import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveMvShortcut } from '../frontend/js/mv-shortcuts.js';

test('mvyoutube.com/VIDEO_ID converts to a YouTube watch URL', () => {
  const result = resolveMvShortcut('https://mvyoutube.com/l5CpJHVFqaE?si=abc');
  assert.equal(result.platform,'YouTube');
  assert.equal(result.type,'branded-domain');
  assert.equal(new URL(result.url).searchParams.get('v'),'l5CpJHVFqaE');
  assert.equal(new URL(result.url).searchParams.get('si'),'abc');
});
test('current Vercel domain path shortcut works', () => {
  const result = resolveMvShortcut('https://mediavault-five.vercel.app/mv/youtube/l5CpJHVFqaE');
  assert.equal(result.platform,'YouTube');
  assert.equal(new URL(result.url).searchParams.get('v'),'l5CpJHVFqaE');
});
test('Instagram branded shortcut retains original route and query', () => {
  const result = resolveMvShortcut('https://mvinstagram.com/reel/ABC123/?utm_source=share');
  assert.equal(result.platform,'Instagram');
  assert.equal(new URL(result.url).pathname,'/reel/ABC123/');
  assert.equal(new URL(result.url).searchParams.get('utm_source'),'share');
});
test('bare MV host shorthand is accepted by the input resolver', () => {
  const result = resolveMvShortcut('mvyoutube.com/l5CpJHVFqaE');
  assert.equal(result.platform,'YouTube');
  assert.equal(new URL(result.url).searchParams.get('v'),'l5CpJHVFqaE');
});
test('www.mvyoutube.com is normalized to the branded MV host', () => {
  const result = resolveMvShortcut('https://www.mvyoutube.com/ulRCDLAMybI');
  assert.equal(result.platform,'YouTube');
  assert.equal(result.type,'branded-domain');
  assert.equal(new URL(result.url).searchParams.get('v'),'ulRCDLAMybI');
});
test('unknown hosts and insecure links are not shortcuts', () => {
  assert.equal(resolveMvShortcut('https://example.com/video'),null);
  assert.equal(resolveMvShortcut('http://mvyoutube.com/abcdef'),null);
});
