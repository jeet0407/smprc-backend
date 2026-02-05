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
    try {
      // First check if user exists to avoid foreign key constraint error
      const userExists = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { id: true },
      });

      if (!userExists) {
        console.error(
          `⚠️ Audit log skipped: User ${userId} not found in database`,
        );
        return;
      }

      await this.prisma.auditLog.create({
        data: {
          userId,
          action,
          documentId,
          meta,
        },
      });
    } catch (error) {
      console.error('Failed to create audit log:', error);
      throw error;
    }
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
