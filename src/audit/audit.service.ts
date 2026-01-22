import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditAction, Prisma } from '@prisma/client';

interface CreateAuditParams {
  userId: string;
  action: AuditAction;
  documentId?: string;
  meta?: Prisma.InputJsonValue;
}

@Injectable()
export class AuditService {
  constructor(private prisma: PrismaService) {}

  async log({
    userId,
    action,
    documentId,
    meta,
  }: CreateAuditParams): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        userId,
        action,
        documentId,
        meta,
      },
    });
  }

  async getAll(limit = 20, offset = 0) {
    return this.prisma.auditLog.findMany({
      take: limit,
      skip: offset,
      orderBy: {
        createdAt: 'desc',
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            role: true,
          },
        },
        document: {
          select: {
            id: true,
            title: true,
          },
        },
      },
    });
  }
}
