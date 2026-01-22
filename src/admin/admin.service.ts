import { Injectable, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import * as bcrypt from 'bcrypt';
import { AuditAction, UserRole } from '@prisma/client';
import { AuditService } from 'src/audit/audit.service';

@Injectable()
export class AdminService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  async createClub(
    name: string,
    email: string,
    password: string,
    adminId: string,
  ) {
    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const club = await tx.club.create({
          data: { name, email },
        });

        await tx.user.create({
          data: {
            name: `${name} Club`,
            email,
            passwordHash: await bcrypt.hash(password, 10),
            role: UserRole.STUDENT_HEAD,
            clubId: club.id,
          },
        });

        await this.audit.log({
          userId: adminId,
          action: AuditAction.CREATED,
          meta: {
            entity: 'CLUB',
            clubId: club.id,
            clubName: club.name,
          },
        });

        return club;
      });

      return result;
    } catch (err: unknown) {
      const error = err as { code?: string };
      if (error?.code === 'P2002') {
        throw new ConflictException('Club or email already exists');
      }
      throw err;
    }
  }

  getClubs() {
    return this.prisma.club.findMany();
  }

  async createFaculty(
    name: string,
    email: string,
    password: string,
    adminId: string,
  ) {
    try {
      const faculty = await this.prisma.user.create({
        data: {
          name,
          email,
          passwordHash: await bcrypt.hash(password, 10),
          role: UserRole.FACULTY,
        },
      });

      await this.audit.log({
        userId: adminId,
        action: AuditAction.CREATED,
        meta: {
          entity: 'USER',
          role: 'FACULTY',
          createdUserId: faculty.id,
        },
      });

      return faculty;
    } catch (err) {
      const error = err as { code?: string };
      if (error?.code === 'P2002') {
        throw new ConflictException('A user with this email already exists');
      }
      throw err;
    }
  }

  async getAudits(limit: number, offset: number) {
    return this.audit.getAll(limit, offset);
  }
}
