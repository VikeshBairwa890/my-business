import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import prisma from '../src/prisma.mjs';
import { OtpService, OTP_TTL_MS, MAX_SIGNUP_OTP_SENDS } from '../src/services/auth/OtpService.mjs';

const origDelegate = prisma.verificationOtp;
const origFetch = globalThis.fetch;
const origEnv = { ...process.env };

let store;
let sentOtps;

beforeEach(() => {
  store = new Map();
  sentOtps = [];

  delete process.env.EMAIL_SERVER_HOST;
  delete process.env.EMAIL_SERVER_USER;
  delete process.env.EMAIL_SERVER_PASSWORD;
  process.env.RESEND_API_KEY = 're_test_mock_key';

  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    const match = body.html.match(/>\s*(\d{6})\s*</);
    sentOtps.push(match ? match[1] : null);
    return new Response(JSON.stringify({ id: 'mock_email_id' }), { status: 200 });
  };

  prisma.verificationOtp = {
    async findUnique({ where }) {
      const key = `${where.target_purpose.target}:${where.target_purpose.purpose}`;
      const row = store.get(key);
      return row ? { ...row } : null;
    },
    async upsert({ where, create, update }) {
      const key = `${where.target_purpose.target}:${where.target_purpose.purpose}`;
      const existing = store.get(key);
      const next = existing
        ? { ...existing, ...update, updatedAt: new Date() }
        : { id: `otp_${store.size + 1}`, ...create, createdAt: new Date(), updatedAt: new Date() };
      store.set(key, next);
      return { ...next };
    },
    async update({ where, data }) {
      for (const [k, row] of store.entries()) {
        if (row.id === where.id) {
          const next = { ...row, ...data, updatedAt: new Date() };
          store.set(k, next);
          return { ...next };
        }
      }
      throw new Error('Not found');
    },
    async delete({ where }) {
      if (where.id) {
        for (const [k, row] of store.entries()) {
          if (row.id === where.id) {
            store.delete(k);
            return { ...row };
          }
        }
      } else if (where.target_purpose) {
        const key = `${where.target_purpose.target}:${where.target_purpose.purpose}`;
        const row = store.get(key);
        store.delete(key);
        return row;
      }
      throw new Error('Not found');
    },
  };
});

afterEach(() => {
  prisma.verificationOtp = origDelegate;
  globalThis.fetch = origFetch;
  process.env = { ...origEnv };
});

test('OTP expires in 30 seconds, does not expose devOtp, and blocks on 4th send attempt', async () => {
  assert.equal(OTP_TTL_MS, 30000);
  assert.equal(MAX_SIGNUP_OTP_SENDS, 3);

  const email = 'TestUser@Example.com';
  for (let i = 1; i <= 3; i++) {
    const res = await OtpService.issueOtp({
      target: email,
      purpose: 'SIGNUP',
      subject: 'Verify',
      heading: 'Verify',
    });
    assert.equal(res.devOtp, undefined);
    assert.equal(res.expiresInSeconds, 30);
    assert.equal(res.sendCount, i);
    assert.equal(res.attemptsRemaining, 3 - i);
  }

  assert.equal(sentOtps.length, 3);

  // 4th attempt blocks the email permanently
  await assert.rejects(
    () => OtpService.issueOtp({ target: email, purpose: 'SIGNUP', subject: 'Verify', heading: 'Verify' }),
    (err) => err.status === 403 && /blocked/i.test(err.message)
  );

  // Subsequent signup attempt continues returning Email ID is blocked
  await assert.rejects(
    () => OtpService.issueOtp({ target: email, purpose: 'SIGNUP', subject: 'Verify', heading: 'Verify' }),
    (err) => err.status === 403 && /Email ID is blocked/i.test(err.message)
  );
});

test('Expired OTP is rejected without resetting sendCount, and valid OTP verifies & consumes', async () => {
  const email = 'verify@example.com';
  await OtpService.issueOtp({ target: email, purpose: 'SIGNUP', subject: 'Verify', heading: 'Verify' });
  const code1 = sentOtps[0];

  // Force expiry past 30s
  const key = `${email}:SIGNUP`;
  store.get(key).expiresAt = new Date(Date.now() - 1000);

  await assert.rejects(
    () => OtpService.verifyOtp({ target: email, purpose: 'SIGNUP', otp: code1, consume: true }),
    (err) => err.status === 400 && /expired/i.test(err.message)
  );

  // Record must still exist so sendCount is preserved
  assert.equal(store.get(key).sendCount, 1);

  // Resend (2nd attempt) and verify cleanly
  await OtpService.issueOtp({ target: email, purpose: 'SIGNUP', subject: 'Verify', heading: 'Verify' });
  assert.equal(store.get(key).sendCount, 2);

  const ok = await OtpService.verifyOtp({ target: email, purpose: 'SIGNUP', otp: sentOtps[1], consume: true });
  assert.equal(ok, true);
  assert.equal(store.has(key), false);
});
