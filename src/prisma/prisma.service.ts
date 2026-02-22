// src/prisma/prisma.service.ts
import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor() {
    super({
      datasources: {
        db: {
          url: process.env.DATABASE_URL,
        },
      },
      log: ['warn', 'error'],
      // Extended timeouts for Neon serverless
      // Neon free tier auto-suspends and takes time to wake up
      errorFormat: 'pretty',
    });
  }

  async onModuleInit() {
    // Add retry logic for initial connection
    let retries = 3;
    while (retries > 0) {
      try {
        await this.$connect();
        console.log('✅ Database connected successfully');
        break;
      } catch (error) {
        retries--;
        console.error(
          `❌ Database connection failed. Retries left: ${retries}`,
          error instanceof Error ? error.message : error,
        );
        if (retries === 0) throw error;
        // Wait 2 seconds before retry
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
