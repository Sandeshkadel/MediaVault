import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/info.js';

function makeResponse() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

test('YouTube short URL returns public preview metadata without fake download formats', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const requested = new URL(input);
    assert.equal(requested.origin, 'https://www.youtube.com');
    assert.equal(requested.pathname, '/oembed');
    assert.match(requested.searchParams.get('url'), /watch\?v=l5CpJHVFqaE/);
    return new Response(JSON.stringify({
      title: 'Test video title',
      author_name: 'Test creator',
      thumbnail_url: 'https://i.ytimg.com/vi/l5CpJHVFqaE/hqdefault.jpg'
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    const response = makeResponse();
    await handler({
      method: 'POST',
      body: { url: 'https://youtu.be/l5CpJHVFqaE?si=BO6Ml23UbAWzXuCO' }
    }, response);

    assert.equal(response.statusCode, 200);
    assert.equal(response.body.id, 'l5CpJHVFqaE');
    assert.equal(response.body.title, 'Test video title');
    assert.equal(response.body.uploader, 'Test creator');
    assert.equal(response.body.download_supported, false);
    assert.deepEqual(response.body.formats, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('unsupported hosts receive a clear platform-worker response', async () => {
  const response = makeResponse();
  await handler({ method: 'POST', body: { url: 'https://example.com/video' } }, response);
  assert.equal(response.statusCode, 422);
  assert.equal(response.body.code, 'PLATFORM_WORKER_REQUIRED');
});
