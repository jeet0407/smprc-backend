import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { UserRole, AuditAction } from '@prisma/client';
import { AuditService } from '../../audit/audit.service';

interface RequestWithUser extends Request {
  user?: {
    id: string;
    role: UserRole;
  };
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private audit: AuditService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(
      'roles',
      [context.getHandler(), context.getClass()],
    );

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithUser>();
    const user = request.user;

    if (!user) return false;

    const allowed = requiredRoles.includes(user.role);

    if (!allowed) {
      // 🔐 AUDIT FORBIDDEN ATTEMPT
      void this.audit.log({
        userId: user.id,
        action: AuditAction.REJECTED,
        meta: {
          reason: 'ROLE_FORBIDDEN',
          requiredRoles,
          actualRole: user.role,
          path: request.originalUrl,
          method: request.method,
        },
      });
    }

    return allowed;
  }
}
