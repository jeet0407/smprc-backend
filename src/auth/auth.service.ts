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
      include: { club: true },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Invalid credentials');
    }

    // Check if club is active for STUDENT_HEAD users
    if (
      user.role === UserRole.STUDENT_HEAD &&
      user.club &&
      !user.club.isActive
    ) {
      throw new UnauthorizedException('Club account is deactivated');
    }

    const passwordHash: string = user.passwordHash;

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
    const isPasswordValid: boolean = await bcrypt.compare(
      password,
      passwordHash,
    );

    if (!isPasswordValid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (loginType === 'STUDENT_HEAD' && user.role !== UserRole.STUDENT_HEAD) {
      throw new ForbiddenException('Access denied');
    }

    if (loginType === 'FACULTY' && !isFacultyRole(user.role)) {
      throw new ForbiddenException('Access denied');
    }

    const token: string = this.jwt.sign({
      sub: user.id,
      role: user.role,
    });

    return { token };
  }
}
