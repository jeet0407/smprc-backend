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
    // HASH PASSWORD OUTSIDE TRANSACTION (consider cost factor 10 for faster hashing)
    const passwordHash = await bcrypt.hash(password, 10);

    try {
      // TRANSACTION with parallel creates using raw SQL or createMany workaround
      const club = await this.prisma.$transaction(
        async (tx) => {
          const club = await tx.club.create({
            data: { name, email },
            select: { id: true, name: true, email: true },
          });

          await tx.user.create({
            data: {
              name: `${name} Club`,
              email,
              passwordHash,
              role: UserRole.STUDENT_HEAD,
              clubId: club.id,
            },
            select: { id: true },
          });

          return club;
        },
        {
          timeout: 5000, // Explicit timeout
        },
      );

      // AUDIT LOG OUTSIDE TRANSACTION (fire and forget option)
      await this.audit
        .log({
          userId: adminId,
          action: AuditAction.CLUB_CREATED,
          meta: {
            clubId: club.id,
            clubName: club.name,
            clubEmail: club.email,
          },
        })
        .catch((err) => {
          // Log error but don't fail the request
          console.error('Audit log failed:', err);
        });

      return club;
    } catch (err: unknown) {
      const error = err as { code?: string };
      if (error?.code === 'P2002') {
        throw new ConflictException('Club or email already exists');
      }
      throw err;
    }
  }

  getClubs(limit: number, offset: number) {
    return this.prisma.club.findMany({
      orderBy: { createdAt: 'desc' },
      take: limit,
      skip: offset,
    });
  }

  getFaculty(limit: number, offset: number) {
    return this.prisma.user.findMany({
      where: { role: UserRole.FACULTY },
      orderBy: { createdAt: 'desc' },
      take: limit,
      skip: offset,
    });
  }

  getStudentHeads(limit: number, offset: number) {
    return this.prisma.user.findMany({
      where: { role: UserRole.STUDENT_HEAD },
      orderBy: { createdAt: 'desc' },
      take: limit,
      skip: offset,
      include: {
        club: {
          select: {
            id: true,
            name: true,
            isActive: true,
          },
        },
      },
    });
  }

  async createFaculty(
    name: string,
    email: string,
    password: string,
    adminId: string,
  ) {
    // hash outside
    const passwordHash = await bcrypt.hash(password, 12);

    try {
      const faculty = await this.prisma.user.create({
        data: {
          name,
          email,
          passwordHash,
          role: UserRole.FACULTY,
        },
      });

      await this.audit.log({
        userId: adminId,
        action: AuditAction.FACULTY_CREATED,
        meta: {
          facultyId: faculty.id,
          facultyName: faculty.name,
          email: faculty.email,
        },
      });

      return faculty;
    } catch (err: unknown) {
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

  async activateClub(clubId: string, adminId: string) {
    const club = await this.prisma.club.update({
      where: { id: clubId },
      data: { isActive: true },
    });

    await this.audit.log({
      userId: adminId,
      action: AuditAction.CLUB_ACTIVATED,
      meta: {
        clubId: club.id,
        clubName: club.name,
        clubEmail: club.email,
      },
    });

    return club;
  }

  async deactivateClub(clubId: string, adminId: string) {
    const club = await this.prisma.club.update({
      where: { id: clubId },
      data: { isActive: false },
    });

    await this.audit.log({
      userId: adminId,
      action: AuditAction.CLUB_DEACTIVATED,
      meta: {
        clubId: club.id,
        clubName: club.name,
        clubEmail: club.email,
      },
    });

    return club;
  }

  async activateFaculty(facultyId: string, adminId: string) {
    const faculty = await this.prisma.user.update({
      where: { id: facultyId },
      data: { isActive: true },
    });

    await this.audit.log({
      userId: adminId,
      action: AuditAction.FACULTY_ACTIVATED,
      meta: {
        facultyId: faculty.id,
        facultyName: faculty.name,
        email: faculty.email,
      },
    });

    return faculty;
  }

  async deactivateFaculty(facultyId: string, adminId: string) {
    const faculty = await this.prisma.user.update({
      where: { id: facultyId },
      data: { isActive: false },
    });

    await this.audit.log({
      userId: adminId,
      action: AuditAction.FACULTY_DEACTIVATED,
      meta: {
        facultyId: faculty.id,
        facultyName: faculty.name,
        email: faculty.email,
      },
    });

    return faculty;
  }
}
