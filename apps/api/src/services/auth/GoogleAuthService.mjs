import { randomBytes } from 'node:crypto';
import prisma from '../../prisma.mjs';
import { hashToken } from './password.util.mjs';

function getAllowedGoogleClientIds() {
  return [
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_WEB_CLIENT_ID,
    process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID,
  ]
    .flatMap((val) => (val ? val.split(',') : []))
    .map((s) => s.trim())
    .filter(Boolean);
}

async function verifyGoogleCredentials({ idToken, accessToken }) {
  const allowedClientIds = getAllowedGoogleClientIds();

  if (idToken) {
    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`
    );
    if (!res.ok) {
      const error = new Error('Google verification failed. Please try again.');
      error.status = 401;
      throw error;
    }
    const payload = await res.json();
    const isVerified = payload.email_verified === true || payload.email_verified === 'true';
    if (!payload.email || !isVerified) {
      const error = new Error('Google account email is not verified.');
      error.status = 401;
      throw error;
    }
    if (allowedClientIds.length > 0 && !allowedClientIds.includes(payload.aud)) {
      const error = new Error('Google token does not match this application.');
      error.status = 401;
      throw error;
    }
    return {
      email: String(payload.email).trim().toLowerCase(),
      name: String(payload.name || payload.email.split('@')[0] || 'Contractor').trim(),
      picture: String(payload.picture || '').trim(),
    };
  }

  if (accessToken) {
    if (allowedClientIds.length > 0) {
      const tokenRes = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`
      );
      if (!tokenRes.ok) {
        const error = new Error('Google verification failed. Please try again.');
        error.status = 401;
        throw error;
      }
      const tokenInfo = await tokenRes.json();
      const audience = tokenInfo.aud || tokenInfo.azp;
      if (!allowedClientIds.includes(audience)) {
        const error = new Error('Google token does not match this application.');
        error.status = 401;
        throw error;
      }
    }

    const userRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!userRes.ok) {
      const error = new Error('Unable to fetch Google profile. Please try again.');
      error.status = 401;
      throw error;
    }
    const profile = await userRes.json();
    if (!profile.email || !profile.email_verified) {
      const error = new Error('Google account email is not verified.');
      error.status = 401;
      throw error;
    }
    return {
      email: String(profile.email).trim().toLowerCase(),
      name: String(profile.name || profile.email.split('@')[0] || 'Contractor').trim(),
      picture: String(profile.picture || '').trim(),
    };
  }

  const error = new Error('Google credentials are required.');
  error.status = 400;
  throw error;
}

export class GoogleAuthService {
  /**
   * Signs in an existing user or creates a new Contractor Organization & Owner account via Google.
   */
  static async authenticate({ idToken, accessToken, organization }) {
    const googleUser = await verifyGoogleCredentials({ idToken, accessToken });

    const existingUser = await prisma.user.findUnique({
      where: { email: googleUser.email },
      include: { organization: true },
    });

    if (existingUser) {
      if (!existingUser.active) {
        const error = new Error('Your account has been deactivated. Please contact support.');
        error.status = 403;
        throw error;
      }

      const rawToken = randomBytes(32).toString('hex');
      const tokenHash = hashToken(rawToken);
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

      await prisma.session.create({
        data: {
          tokenHash,
          userId: existingUser.id,
          expiresAt,
        },
      });

      return {
        token: rawToken,
        isNewUser: false,
        user: {
          id: existingUser.id,
          name: existingUser.name,
          email: existingUser.email,
          phone: existingUser.phone || '',
          avatar: existingUser.avatar || googleUser.picture || '',
          role: existingUser.role,
          orgId: existingUser.orgId,
          organizationName: existingUser.organization?.name || '',
        },
      };
    }

    const firmName = organization?.trim() || `${googleUser.name}'s Workspace`;

    return await prisma.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: {
          name: firmName,
          phone: '',
        },
      });

      const user = await tx.user.create({
        data: {
          orgId: org.id,
          name: googleUser.name,
          email: googleUser.email,
          phone: '',
          avatar: googleUser.picture || '',
          passwordHash: 'GOOGLE_OAUTH_ONLY',
          role: 'OWNER',
        },
      });

      const rawToken = randomBytes(32).toString('hex');
      const tokenHash = hashToken(rawToken);
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

      await tx.session.create({
        data: {
          tokenHash,
          userId: user.id,
          expiresAt,
        },
      });

      return {
        token: rawToken,
        isNewUser: true,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          phone: '',
          avatar: user.avatar || '',
          role: user.role,
          orgId: org.id,
          organizationName: org.name,
        },
      };
    });
  }
}

export default GoogleAuthService;
