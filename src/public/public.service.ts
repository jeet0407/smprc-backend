import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { UserRole } from '@prisma/client';

@Injectable()
export class PublicService {
  constructor(private prisma: PrismaService) {}

  async getClubs() {
    return this.prisma.club.findMany({
      select: {
        id: true,
        name: true,
      },
      orderBy: {
        name: 'asc',
      },
    });
  }

  async getFaculties() {
    return this.prisma.user.findMany({
      where: {
        isActive: true,
        role: {
          in: [UserRole.FACULTY], //super admin is not shown in public
        },
      },
      select: {
        id: true,
        name: true,
        email: true,
        department: true,
        isOnLeave: true,
      },
      orderBy: {
        name: 'asc',
      },
    });
  }
}
