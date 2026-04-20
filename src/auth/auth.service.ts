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
import { IpSecurityService } from '../security/ip-security.service';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { JwtService } from '@nestjs/jwt';
import { AuditAction, UserRole } from '@prisma/client';
import { AuditService } from '../audit/audit.service';

function isFacultyRole(role: UserRole): boolean {
  return role === UserRole.FACULTY || role === UserRole.SUPER_ADMIN;
}

function isOfficeRole(role: UserRole): boolean {
  return (
    role === UserRole.OFFICE_CLERK ||
    role === UserRole.CHAIRMAN_F_SW ||
    role === UserRole.ASSOCIATE_DEAN_SW ||
    role === UserRole.DEAN_SW
  );
}

type PasswordResetTokenData = {
  userId: string;
  email: string;
  type: 'NEW_USER' | 'FORGOT_PASSWORD';
};

@Injectable()
export class AuthService {
  private readonly RESET_TOKEN_PREFIX = 'password-reset:';
  private readonly NEW_USER_TTL = 12 * 60 * 60; //12 hours
  private readonly FORGOT_PASSWORD_TTL = 60 * 60; //60 minutes

  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    private redis: RedisService,
    private email: EmailService,
    private audit: AuditService,
    private ipSecurity: IpSecurityService,
  ) {}

  async login(
    email: string,
    password: string,
    loginType: 'FACULTY' | 'STUDENT_HEAD' | 'OFFICE',
    ip: string,
  ) {
    // Step 1: Check if IP is blocked
    await this.ipSecurity.checkAndThrowIfBlocked(ip);

    // Step 2: Find user
    const user = await this.prisma.user.findUnique({
      where: { email },
    });

    // Step 3: Validate user exists and is active
    if (!user || !user.isActive) {
      await this.ipSecurity.recordFailedAttempt(ip, email);
      throw new UnauthorizedException('Invalid credentials');
    }

    // Step 4: Check mustResetPassword flag
    if (user.mustResetPassword) {
      throw new ForbiddenException(
        'Please set your password for first time login using the Forgot Password flow',
      );
    }

    // Step 5: Check club status for student heads
    if (user.role === UserRole.STUDENT_HEAD && user.clubId) {
      const club = await this.prisma.club.findUnique({
        where: { id: user.clubId },
        select: { isActive: true },
      });

      if (!club?.isActive) {
        await this.ipSecurity.recordFailedAttempt(ip, email);
        throw new UnauthorizedException('Invalid credentials');
      }
    }

    // Step 6: Validate password
    const isPasswordValid = await bcrypt.compare(password, user.passwordHash);

    if (!isPasswordValid) {
      await this.ipSecurity.recordFailedAttempt(ip, email);
      throw new UnauthorizedException('Invalid credentials');
    }

    // Step 7: Check login type matches user role
    if (loginType === 'STUDENT_HEAD' && user.role !== UserRole.STUDENT_HEAD) {
      await this.ipSecurity.recordFailedAttempt(ip, email);
      throw new ForbiddenException('Access denied');
    }

    if (loginType === 'FACULTY' && !isFacultyRole(user.role)) {
      await this.ipSecurity.recordFailedAttempt(ip, email);
      throw new ForbiddenException('Access denied');
    }

    if (loginType === 'OFFICE' && !isOfficeRole(user.role)) {
      await this.ipSecurity.recordFailedAttempt(ip, email);
      throw new ForbiddenException('Access denied');
    }

    // Step 8: Login successful - clear failed attempts
    await this.ipSecurity.clearFailedAttempts(ip);

    // Step 9: Generate token
    const token = this.jwt.sign({
      sub: user.id,
      role: user.role,
      clubId: user.clubId ?? null,
    });

    console.log(`✅ Login successful for ${email} from IP ${ip}`);

    return { token };
  }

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

    const storedValue = await this.redis.get(tokenKey);
    console.log('🔍 Verifying token storage:', {
      stored: !!storedValue,
      value: storedValue,
    });

    const resetLink = `${process.env.FRONTEND_URL}/reset-password?token=${token}`;
    console.log('📧 Reset link:', resetLink); //FIXIT

    return this.email.sendPasswordResetEmail({
      to: email,
      name,
      resetLink,
      isNewUser: type === 'NEW_USER',
    });
  }

  async forgotPassword(email: string): Promise<{ message: string }> {
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, name: true, email: true, isActive: true, role: true },
    });

    const successMessage = {
      message:
        'If an account with this email exists, a password reset link has been sent. This may take time, please wait.',
    };

    if (!user || !user.isActive) {
      return successMessage;
    }

    if (user.role === UserRole.SUPER_ADMIN) {
      return successMessage;
    }

    const emailSent = await this.createPasswordResetToken(
      user.id,
      user.email,
      user.name,
      'FORGOT_PASSWORD',
    );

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
      throw new ForbiddenException('Account is deactivated');
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        mustResetPassword: false,
      },
    });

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
