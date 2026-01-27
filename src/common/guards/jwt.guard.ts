import {
  Injectable,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { PrismaService } from '../../prisma/prisma.service';
import { UserRole } from '@prisma/client';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private prisma: PrismaService) {
    super();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const canActivate = await super.canActivate(context);

    if (!canActivate) {
      return false;
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user;

    // Check club active status for STUDENT_HEAD users
    if (user?.role === UserRole.STUDENT_HEAD && user?.id) {
      const dbUser = await this.prisma.user.findUnique({
        where: { id: user.id },
        include: { club: true },
      });

      if (dbUser?.club && !dbUser.club.isActive) {
        throw new UnauthorizedException('Club account is deactivated');
      }
    }

    return true;
  }
}
