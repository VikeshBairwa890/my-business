import prisma from '../../prisma.mjs';
import { hashPassword } from './password.util.mjs';
import { OtpService } from './OtpService.mjs';

export class PasswordResetService {
  /**
   * Generates a 6-digit OTP code for a user requesting password reset.
   */
  static async requestReset({ email }) {
    const normalizedEmail = email.trim().toLowerCase();

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true, email: true, name: true, active: true },
    });

    if (!user) {
      const error = new Error('No account found with this email address.');
      error.status = 404;
      throw error;
    }

    if (!user.active) {
      const error = new Error('This account is deactivated. Please contact support.');
      error.status = 403;
      throw error;
    }

    const result = await OtpService.issueOtp({
      target: normalizedEmail,
      purpose: 'RESET',
      subject: 'ThekaBook - Password Reset Code',
      heading: 'Reset Your ThekaBook Password',
    });

    return {
      ok: true,
      message: result.deliveredViaEmail
        ? 'A 6-digit verification code has been sent to your registered email.'
        : 'A 6-digit verification code has been generated.',
      email: result.email,
      devOtp: result.devOtp,
    };
  }

  /**
   * Verifies the 6-digit OTP and updates the user's password.
   */
  static async verifyAndReset({ email, otp, newPassword }) {
    const normalizedEmail = email.trim().toLowerCase();

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true },
    });

    if (!user) {
      const error = new Error('No account found with this email address.');
      error.status = 404;
      throw error;
    }

    await OtpService.verifyOtp({
      target: normalizedEmail,
      purpose: 'RESET',
      otp,
      consume: true,
    });

    const passwordHash = await hashPassword(newPassword);

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash },
      });

      await tx.session.deleteMany({
        where: { userId: user.id },
      });
    });

    return {
      ok: true,
      message: 'Password has been reset successfully. Please sign in with your new password.',
    };
  }
}

export default PasswordResetService;
