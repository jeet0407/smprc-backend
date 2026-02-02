import {
  Injectable,
  ExecutionContext,
  // ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { PrismaService } from '../../prisma/prisma.service';
import { UserRole } from '@prisma/client';
import { Request } from 'express';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private prisma: PrismaService) {
    super();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const canActivate = (await super.canActivate(context)) as boolean;
    if (!canActivate) return false;

    const request = context.switchToHttp().getRequest<Request>();
    const user = request.user;

    // 🔒 Enforce club active status for STUDENT_HEAD
    if (user?.role === UserRole.STUDENT_HEAD && user.clubId) {
      const club = await this.prisma.club.findUnique({
        where: { id: user.clubId },
        select: { isActive: true },
      });

      if (!club?.isActive) {
        // throw new ForbiddenException('Club account is deactivated');
        throw new UnauthorizedException('Invalid credentials - hide LATER'); // hiding so attackers don't know pass if club is deactivated
      }
    }

    return true;
  }
}
