import {
  Injectable,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import * as bcrypt from 'bcrypt';
import { JwtService } from '@nestjs/jwt';
import { UserRole } from '@prisma/client';

function isFacultyRole(role: UserRole): boolean {
  return role === UserRole.FACULTY || role === UserRole.SUPER_ADMIN;
}

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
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

    // 🔒 Block deactivated club accounts at login
    if (user.role === UserRole.STUDENT_HEAD && user.clubId) {
      const club = await this.prisma.club.findUnique({
        where: { id: user.clubId },
        select: { isActive: true },
      });

      if (!club?.isActive) {
        throw new ForbiddenException('Club account is deactivated');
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
}
