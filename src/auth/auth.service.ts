import {
  Injectable,
  UnauthorizedException,
  ForbiddenException,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { EmailService } from '../email/email.service';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { JwtService } from '@nestjs/jwt';
import { AuditAction, UserRole } from '@prisma/client';
import { AuditService } from 'src/audit/audit.service';

function isFacultyRole(role: UserRole): boolean {
  return role === UserRole.FACULTY || role === UserRole.SUPER_ADMIN;
}

type PasswordResetTokenData = {
  userId: string;
  email: string;
  type: 'NEW_USER' | 'FORGOT_PASSWORD';
};

@Injectable()
export class AuthService {
  private readonly RESET_TOKEN_PREFIX = 'password-reset:';
  private readonly NEW_USER_TTL = 24 * 60 * 60; // 24 hours
  private readonly FORGOT_PASSWORD_TTL = 60 * 60; // 1 hour

  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    private redis: RedisService,
    private email: EmailService,
    private audit: AuditService,
  ) {}

  async login(
    email: string,
    password: string,
    loginType: 'FACULTY' | 'STUDENT_HEAD',
  ) {
    const user = await this.prisma.user.findUnique({
      where: { email },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (user.mustResetPassword) {
      throw new ForbiddenException(
        'Please set your password using the link sent to your email',
      );
    }

    if (user.role === UserRole.STUDENT_HEAD && user.clubId) {
      const club = await this.prisma.club.findUnique({
        where: { id: user.clubId },
        select: { isActive: true },
      });

      if (!club?.isActive) {
        throw new UnauthorizedException('Invalid credentials - hide later');
      }
    }

    const isPasswordValid = await bcrypt.compare(password, user.passwordHash);

    if (!isPasswordValid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (loginType === 'STUDENT_HEAD' && user.role !== UserRole.STUDENT_HEAD) {
      throw new ForbiddenException('Access denied');
    }

    if (loginType === 'FACULTY' && !isFacultyRole(user.role)) {
      throw new ForbiddenException('Access denied');
    }

    const token = this.jwt.sign({
      sub: user.id,
      role: user.role,
      clubId: user.clubId ?? null,
    });

    return { token };
  }

  // Generate password reset token and send email
  async createPasswordResetToken(
    userId: string,
    email: string,
    name: string,
    type: 'NEW_USER' | 'FORGOT_PASSWORD',
  ): Promise<boolean> {
    const token = crypto.randomBytes(32).toString('hex');
    const ttl =
      type === 'NEW_USER' ? this.NEW_USER_TTL : this.FORGOT_PASSWORD_TTL;

    const tokenData: PasswordResetTokenData = {
      userId,
      email,
      type,
    };

    const tokenKey = `${this.RESET_TOKEN_PREFIX}${token}`;
    const tokenValue = JSON.stringify(tokenData);

    console.log('🔑 Creating password reset token:', {
      tokenKey,
      tokenValue,
      ttl,
      email,
    });

    await this.redis.set(tokenKey, tokenValue, ttl);

    // Verify token was stored
    const storedValue = await this.redis.get(tokenKey);
    console.log('🔍 Verifying token storage:', {
      stored: !!storedValue,
      value: storedValue,
    });

    const resetLink = `${process.env.FRONTEND_URL}/reset-password?token=${token}`;
    console.log('📧 Reset link:', resetLink);

    return this.email.sendPasswordResetEmail({
      to: email,
      name,
      resetLink,
      isNewUser: type === 'NEW_USER',
    });
  }

  // Forgot password - request reset link
  async forgotPassword(email: string): Promise<{ message: string }> {
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, name: true, email: true, isActive: true, role: true },
    });

    // Always return success message to prevent email enumeration
    const successMessage = {
      message:
        'If an account with this email exists, a password reset link has been sent. this may take time please wait',
    };

    if (!user || !user.isActive) {
      return successMessage;
    }

    // Only allow faculty and student heads to reset password
    if (user.role === UserRole.SUPER_ADMIN) {
      return successMessage;
    }

    //create token and send email
    const emailSent = await this.createPasswordResetToken(
      user.id,
      user.email,
      user.name,
      'FORGOT_PASSWORD',
    );

    // Audit log - Password reset requested
    if (emailSent) {
      this.audit
        .log({
          userId: user.id,
          action: AuditAction.PASSWORD_RESET_REQUESTED,
          meta: {
            email: user.email,
            userName: user.name,
            userRole: user.role,
            requestedAt: new Date().toISOString(),
          },
        })
        .catch((err) => console.error('Audit log failed:', err));
    }

    return successMessage;
  }

  // Reset password using token
  async resetPassword(
    token: string,
    newPassword: string,
  ): Promise<{ message: string }> {
    const tokenKey = `${this.RESET_TOKEN_PREFIX}${token}`;
    const tokenDataStr = await this.redis.get(tokenKey);

    if (!tokenDataStr) {
      throw new BadRequestException('Invalid or expired reset token');
    }

    let tokenData: PasswordResetTokenData;
    try {
      tokenData = JSON.parse(tokenDataStr) as PasswordResetTokenData;
    } catch {
      throw new BadRequestException('Invalid reset token');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: tokenData.userId },
      select: { id: true, isActive: true, email: true, name: true, role: true },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (!user.isActive) {
      throw new ForbiddenException('user not found - hide later');
    }

    // Hash new password and update
    const passwordHash = await bcrypt.hash(newPassword, 10);

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        mustResetPassword: false, // ← Clear the flag
      },
    });

    // Delete token (one-time use)
    await this.redis.del(tokenKey);

    this.audit
      .log({
        userId: user.id,
        action: AuditAction.PASSWORD_RESET_COMPLETED,
        meta: {
          email: user.email,
          userName: user.name,
          userRole: user.role,
          resetType: tokenData.type,
          completedAt: new Date().toISOString(),
        },
      })
      .catch((err) => console.error('Audit log failed:', err));

    return { message: 'Password has been reset successfully' };
  }

  // Verify token is valid (for frontend validation)
  async verifyResetToken(
    token: string,
  ): Promise<{ valid: boolean; email?: string }> {
    const tokenKey = `${this.RESET_TOKEN_PREFIX}${token}`;

    console.log('🔍 Verifying reset token:', {
      token: token.substring(0, 10) + '...',
    });

    const tokenDataRaw = await this.redis.get(tokenKey);

    console.log('📦 Token data from Redis:', {
      found: !!tokenDataRaw,
      type: typeof tokenDataRaw,
    });

    if (!tokenDataRaw) {
      return { valid: false };
    }

    try {
      let tokenData: PasswordResetTokenData;

      // Handle both string and already-parsed object from Upstash
      if (typeof tokenDataRaw === 'string') {
        tokenData = JSON.parse(tokenDataRaw) as PasswordResetTokenData;
      } else {
        tokenData = tokenDataRaw as unknown as PasswordResetTokenData;
      }

      console.log('✅ Token valid for:', tokenData.email);
      return { valid: true, email: tokenData.email };
    } catch (error) {
      console.error('❌ Token parse error:', error);
      return { valid: false };
    }
  }

  async debugGetToken(tokenKey: string): Promise<string | null> {
    return this.redis.get(tokenKey);
  }
}
