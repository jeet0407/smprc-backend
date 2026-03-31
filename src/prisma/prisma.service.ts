// src/prisma/prisma.service.ts
import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);
  private connectPromise: Promise<void> | null = null;
  private hasConnected = false;

  constructor() {
    super({
      datasources: {
        db: {
          url: process.env.DATABASE_URL,
        },
      },
      log: ['warn', 'error'],
      errorFormat: 'pretty',
    });
  }

  async onModuleInit() {
    await this.ensureConnection();
  }

  async ensureConnection(forceReconnect = false) {
    if (forceReconnect) {
      this.hasConnected = false;
      await this.safeDisconnect();
    }

    if (this.hasConnected) {
      return;
    }

    if (!this.connectPromise) {
      this.connectPromise = this.connectWithRetry().finally(() => {
        this.connectPromise = null;
      });
    }

    await this.connectPromise;
  }

  async onModuleDestroy() {
    this.hasConnected = false;
    await this.safeDisconnect();
  }

  private async connectWithRetry() {
    let retries = 3;

    while (retries > 0) {
      try {
        await this.$connect();
        this.hasConnected = true;
        this.logger.log('Database connected successfully');
        return;
      } catch (error) {
        this.hasConnected = false;
        retries--;

        const message = error instanceof Error ? error.message : String(error);
        this.logger.error(
          `Database connection failed. Retries left: ${retries}. ${message}`,
        );

        if (retries === 0) throw error;

        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
  }

  private async safeDisconnect() {
    try {
      await this.$disconnect();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Database disconnect warning: ${message}`);
    }
  }

  private isRetryableConnectionError(error: unknown) {
    if (
      error instanceof Prisma.PrismaClientInitializationError ||
      error instanceof Prisma.PrismaClientRustPanicError
    ) {
      return true;
    }

    const message = error instanceof Error ? error.message : String(error);

    return [
      'P1001',
      'P1017',
      'terminating connection due to administrator command',
      "Can't reach database server",
      'Server has closed the connection',
      'Connection terminated unexpectedly',
    ].some((pattern) => message.includes(pattern));
  }
}
