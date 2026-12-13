import { randomInt, createHash } from 'node:crypto';
import nodemailer from 'nodemailer';
import prisma from '../../prisma.mjs';

export const OTP_TTL_MS = 30 * 1000; // 30 seconds
export const MAX_SIGNUP_OTP_SENDS = 3;
const MAX_OTP_ATTEMPTS = 5;

function hashOtp(target, purpose, otp) {
  return createHash('sha256')
    .update(`${target}:${purpose}:${String(otp).trim()}`)
    .digest('hex');
}

function getSmtpConfig() {
  const host = process.env.EMAIL_SERVER_HOST?.trim();
  const user = process.env.EMAIL_SERVER_USER?.trim();
  const pass = process.env.EMAIL_SERVER_PASSWORD?.trim();
  if (!host || !user || !pass) return null;

  return {
    host,
    port: Number(process.env.EMAIL_SERVER_PORT || 587),
    secure: String(process.env.EMAIL_SERVER_SECURE || 'false').toLowerCase() === 'true',
    auth: { user, pass },
    from: process.env.EMAIL_FROM?.trim() || `ThekaBook <${user}>`,
  };
}

function isEmailConfigured() {
  return Boolean(getSmtpConfig() || process.env.RESEND_API_KEY?.trim());
}

function buildOtpEmailHtml({ heading, otp }) {
  return `
    <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #E2E8F0;border-radius:12px;">
      <h2 style="color:#0F172A;margin:0 0 8px;">${heading}</h2>
      <p style="color:#475569;font-size:14px;line-height:1.5;">Use the 6-digit verification code below to continue with ThekaBook. It expires in <strong>30 seconds</strong>.</p>
      <div style="margin:20px 0;padding:16px;background:#F1F5F9;border-radius:10px;text-align:center;font-size:28px;font-weight:800;letter-spacing:8px;color:#1E3A8A;">
        ${otp}
      </div>
      <p style="color:#94A3B8;font-size:12px;">If you did not request this code, you can safely ignore this email.</p>
    </div>
  `;
}

async function deliverEmailOtp({ to, subject, heading, otp }) {
  const html = buildOtpEmailHtml({ heading, otp });
  const smtp = getSmtpConfig();

  if (smtp) {
    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: smtp.auth,
    });

    await transporter.sendMail({
      from: smtp.from,
      to,
      subject,
      text: `${heading}\n\nYour ThekaBook verification code is: ${otp}\nThis code expires in 30 seconds.`,
      html,
    });
    return true;
  }

  const resendApiKey = process.env.RESEND_API_KEY?.trim();
  if (resendApiKey) {
    const fromAddress = process.env.EMAIL_FROM?.trim() || 'ThekaBook <onboarding@resend.dev>';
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

  const error = new Error('Email delivery service is not configured on the server.');
  error.status = 500;
  throw error;
}

export class OtpService {
  /**
   * Generate, persist in PostgreSQL, and send a 6-digit verification OTP via email.
   * Blocks SIGNUP email permanently after exceeding MAX_SIGNUP_OTP_SENDS (3) requests.
   */
  static async issueOtp({ target, purpose, subject, heading }) {
    const normalizedTarget = String(target || '').trim().toLowerCase();

    const existing = await prisma.verificationOtp.findUnique({
      where: {
        target_purpose: { target: normalizedTarget, purpose },
      },
    });

    if (existing?.blocked) {
      const error = new Error('Email ID is blocked.');
      error.status = 403;
      error.code = 'EMAIL_BLOCKED';
      throw error;
    }

    if (purpose === 'SIGNUP' && existing && existing.sendCount >= MAX_SIGNUP_OTP_SENDS) {
      await prisma.verificationOtp.update({
        where: { id: existing.id },
        data: { blocked: true },
      });
      const error = new Error('Email ID is blocked. You have exceeded the maximum 3 OTP attempts.');
      error.status = 403;
      error.code = 'EMAIL_BLOCKED';
      throw error;
    }

    if (!isEmailConfigured()) {
      const error = new Error('Email delivery service is not configured on the server.');
      error.status = 500;
      throw error;
    }

    const otp = randomInt(100000, 999999).toString();
    const codeHash = hashOtp(normalizedTarget, purpose, otp);
    const expiresAt = new Date(Date.now() + OTP_TTL_MS);
    const nextSendCount = existing ? existing.sendCount + 1 : 1;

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
        sendCount: 1,
        blocked: false,
      },
      update: {
        codeHash,
        expiresAt,
        attempts: 0,
        sendCount: nextSendCount,
      },
    });

    try {
      await deliverEmailOtp({
        to: normalizedTarget,
        subject,
        heading,
        otp,
      });
    } catch (mailError) {
      // Roll back sendCount if email delivery itself failed so transient SMTP errors don't unfairly block
      if (existing) {
        await prisma.verificationOtp.update({
          where: { id: existing.id },
          data: {
            codeHash: existing.codeHash,
            expiresAt: existing.expiresAt,
            attempts: existing.attempts,
            sendCount: existing.sendCount,
          },
        }).catch(() => {});
      } else {
        await prisma.verificationOtp.delete({
          where: { target_purpose: { target: normalizedTarget, purpose } },
        }).catch(() => {});
      }
      throw mailError;
    }

    return {
      email: normalizedTarget,
      expiresInSeconds: 30,
      sendCount: nextSendCount,
      maxSends: purpose === 'SIGNUP' ? MAX_SIGNUP_OTP_SENDS : null,
      attemptsRemaining: purpose === 'SIGNUP' ? Math.max(0, MAX_SIGNUP_OTP_SENDS - nextSendCount) : null,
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

    if (record?.blocked) {
      const error = new Error('Email ID is blocked.');
      error.status = 403;
      error.code = 'EMAIL_BLOCKED';
      throw error;
    }

    if (!record) {
      const error = new Error('No verification request found. Please request a new code.');
      error.status = 400;
      throw error;
    }

    if (new Date() > record.expiresAt) {
      const error = new Error('Verification code has expired (valid for 30 seconds). Please resend a new code.');
      error.status = 400;
      throw error;
    }

    if (record.attempts >= MAX_OTP_ATTEMPTS) {
      const error = new Error('Too many incorrect attempts for this code. Please request a new code.');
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
