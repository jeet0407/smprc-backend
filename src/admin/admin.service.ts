import { Injectable, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditAction, UserRole } from '@prisma/client';
import { AuditService } from 'src/audit/audit.service';
import { AuthService } from 'src/auth/auth.service';
import { randomBytes } from 'crypto';
import * as bcrypt from 'bcrypt';

@Injectable()
export class AdminService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private authService: AuthService,
  ) {}

  async createClub(name: string, email: string, adminId: string) {
    const randomPassword = randomBytes(32).toString('hex');
    const passwordHash = await bcrypt.hash(randomPassword, 10);

    try {
      const result = await this.prisma.$transaction(
        async (tx) => {
          const club = await tx.club.create({
            data: { name, email },
            select: { id: true, name: true, email: true },
          });

          const user = await tx.user.create({
            data: {
              name: `${name} Club`,
              email,
              passwordHash,
              role: UserRole.STUDENT_HEAD,
              clubId: club.id,
              mustResetPassword: true,
            },
            select: { id: true, name: true, email: true },
          });

          return { club, user };
        },
        { timeout: 5000 },
      );

      // Send welcome email with password reset link (fire and forget)
      this.authService
        .createPasswordResetToken(
          result.user.id,
          result.user.email,
          result.user.name,
          'NEW_USER',
        )
        .catch((err) => console.error('Failed to send welcome email:', err));

      // Audit log (fire and forget)
      this.audit
        .log({
          userId: adminId,
          action: AuditAction.CLUB_CREATED,
          meta: {
            clubId: result.club.id,
            clubName: result.club.name,
            clubEmail: result.club.email,
          },
        })
        .catch((err) => console.error('Audit log failed:', err));

      return result.club;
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
      select: {
        id: true,
        name: true,
        email: true,
        isActive: true,
        signatureUrl: true,
        department: true,
        createdAt: true,
      },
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
    department: string,
    adminId: string,
  ) {
    const randomPassword = randomBytes(32).toString('hex');
    const passwordHash = await bcrypt.hash(randomPassword, 10);

    try {
      const faculty = await this.prisma.user.create({
        data: {
          name,
          email,
          passwordHash,
          role: UserRole.FACULTY,
          department, // Add department
          mustResetPassword: true,
        },
        select: { id: true, name: true, email: true, department: true },
      });

      // Send welcome email with password reset link (fire and forget)
      this.authService
        .createPasswordResetToken(
          faculty.id,
          faculty.email,
          faculty.name,
          'NEW_USER',
        )
        .catch((err) => console.error('Failed to send welcome email:', err));

      // Audit log (fire and forget)
      this.audit
        .log({
          userId: adminId,
          action: AuditAction.FACULTY_CREATED,
          meta: {
            facultyId: faculty.id,
            facultyName: faculty.name,
            email: faculty.email,
            department: faculty.department, // Add to audit
          },
        })
        .catch((err) => console.error('Audit log failed:', err));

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
