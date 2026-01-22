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

  async createClub(name: string, adminId: string) {
    try {
      const club = await this.prisma.club.create({
        data: { name },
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
    } catch (err: unknown) {
      const error = err as { code?: string };
      if (error?.code === 'P2002') {
        throw new ConflictException('A club with this name already exists');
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
          // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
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

  async createStudentHead(
    name: string,
    email: string,
    password: string,
    clubId: string,
    adminId: string,
  ) {
    try {
      const studentHead = await this.prisma.user.create({
        data: {
          name,
          email,
          // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
          passwordHash: await bcrypt.hash(password, 10),
          role: UserRole.STUDENT_HEAD,
          studentClubId: clubId,
        },
      });

      await this.audit.log({
        userId: adminId,
        action: AuditAction.CREATED,
        meta: {
          entity: 'USER',
          role: 'STUDENT_HEAD',
          createdUserId: studentHead.id,
          clubId,
        },
      });

      return studentHead;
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
