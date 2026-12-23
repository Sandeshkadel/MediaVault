import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, timingSafeEqual } from 'node:crypto';

function makeTicket(payload, secret) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', secret).update(encoded).digest('base64url');
  return encoded + '.' + signature;
}

function verifyTicket(ticket, secret, now) {
  try {
    const [encoded, signature] = ticket.split('.');
    const expected = createHmac('sha256', secret).update(encoded).digest();
    const actual = Buffer.from(signature, 'base64url');
    if (actual.length !== expected.length || !timingSafeEqual(expected, actual)) return null;
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    return Number(payload.exp) >= now ? payload : null;
  } catch {
    return null;
  }
}

test('download tickets are signed, stateless and time-limited', () => {
  const payload = { url: 'https://youtu.be/l5CpJHVFqaE', format_id: '18', exp: 2000 };
  const ticket = makeTicket(payload, 'test-secret');
  assert.deepEqual(verifyTicket(ticket, 'test-secret', 1999), payload);
  assert.equal(verifyTicket(ticket, 'incorrect-secret', 1999), null);
  assert.equal(verifyTicket(ticket, 'test-secret', 2001), null);
});

test('tampering with a ticket is rejected', () => {
  const ticket = makeTicket({ url: 'https://youtu.be/l5CpJHVFqaE', format_id: '18', exp: 2000 }, 'test-secret');
  const [encoded, signature] = ticket.split('.');
  const alteredSignature = (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1);
  const changed = encoded + '.' + alteredSignature;
  assert.equal(verifyTicket(changed, 'test-secret', 1999), null);
});
