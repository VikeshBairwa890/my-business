import { randomInt, createHash } from 'node:crypto';
import prisma from '../../prisma.mjs';

const OTP_TTL_MS = 15 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;

function hashOtp(target, purpose, otp) {
  return createHash('sha256')
    .update(`${target}:${purpose}:${String(otp).trim()}`)
    .digest('hex');
}

async function deliverEmailOtp({ to, subject, heading, otp }) {
  const resendApiKey = process.env.RESEND_API_KEY;
  if (!resendApiKey) {
    return false;
  }

  const fromAddress = process.env.EMAIL_FROM || 'ThekaBook <onboarding@resend.dev>';
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #E2E8F0;border-radius:12px;">
      <h2 style="color:#0F172A;margin:0 0 8px;">${heading}</h2>
      <p style="color:#475569;font-size:14px;line-height:1.5;">Use the 6-digit verification code below to continue with ThekaBook. It expires in 15 minutes.</p>
      <div style="margin:20px 0;padding:16px;background:#F1F5F9;border-radius:10px;text-align:center;font-size:28px;font-weight:800;letter-spacing:8px;color:#1E3A8A;">
        ${otp}
      </div>
      <p style="color:#94A3B8;font-size:12px;">If you did not request this code, you can safely ignore this email.</p>
    </div>
  `;

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${resendApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: fromAddress,
      to: [to],
      subject,
      html,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Unable to send verification email (${res.status}): ${errText || 'Mail error'}`);
  }

  return true;
}

export class OtpService {
  /**
   * Generate, persist in PostgreSQL, and deliver a 6-digit verification OTP.
   */
  static async issueOtp({ target, purpose, subject, heading }) {
    const normalizedTarget = String(target || '').trim().toLowerCase();
    const otp = randomInt(100000, 999999).toString();
    const codeHash = hashOtp(normalizedTarget, purpose, otp);
    const expiresAt = new Date(Date.now() + OTP_TTL_MS);

    await prisma.verificationOtp.upsert({
      where: {
        target_purpose: { target: normalizedTarget, purpose },
      },
      create: {
        target: normalizedTarget,
        purpose,
        codeHash,
        expiresAt,
        attempts: 0,
      },
      update: {
        codeHash,
        expiresAt,
        attempts: 0,
      },
    });

    const deliveredViaEmail = await deliverEmailOtp({
      to: normalizedTarget,
      subject,
      heading,
      otp,
    });

    if (!deliveredViaEmail) {
      console.log(`[ThekaBook Security] ${purpose} OTP for ${normalizedTarget}: ${otp}`);
    }

    return {
      email: normalizedTarget,
      deliveredViaEmail,
      // Expose preview code only when no live email provider is configured
      devOtp: !deliveredViaEmail ? otp : undefined,
    };
  }

  /**
   * Verify a 6-digit OTP stored in PostgreSQL and consume it on success.
   */
  static async verifyOtp({ target, purpose, otp, consume = true }) {
    const normalizedTarget = String(target || '').trim().toLowerCase();
    const record = await prisma.verificationOtp.findUnique({
      where: {
        target_purpose: { target: normalizedTarget, purpose },
      },
    });

    if (!record) {
      const error = new Error('No verification request found or OTP has expired. Please request a new code.');
      error.status = 400;
      throw error;
    }

    if (new Date() > record.expiresAt) {
      await prisma.verificationOtp.delete({ where: { id: record.id } }).catch(() => {});
      const error = new Error('Verification code has expired. Please request a new code.');
      error.status = 400;
      throw error;
    }

    if (record.attempts >= MAX_OTP_ATTEMPTS) {
      await prisma.verificationOtp.delete({ where: { id: record.id } }).catch(() => {});
      const error = new Error('Too many incorrect attempts. Please request a new code.');
      error.status = 429;
      throw error;
    }

    const inputHash = hashOtp(normalizedTarget, purpose, otp);
    if (record.codeHash !== inputHash) {
      const nextAttempts = record.attempts + 1;
      await prisma.verificationOtp.update({
        where: { id: record.id },
        data: { attempts: nextAttempts },
      });
      const remaining = MAX_OTP_ATTEMPTS - nextAttempts;
      const error = new Error(`Invalid verification code. ${remaining} attempt(s) remaining.`);
      error.status = 400;
      throw error;
    }

    if (consume) {
      await prisma.verificationOtp.delete({ where: { id: record.id } }).catch(() => {});
    }

    return true;
  }
}

export default OtpService;
