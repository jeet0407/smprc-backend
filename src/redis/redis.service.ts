import { Injectable, OnModuleInit } from '@nestjs/common';
import { Redis } from '@upstash/redis';

@Injectable()
export class RedisService implements OnModuleInit {
  private readonly redis: Redis;

  constructor() {
    const url = process.env.UPSTASH_REDIS_REST_URL;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN;

    if (!url || !token) {
      throw new Error(
        'UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must be defined',
      );
    }

    this.redis = new Redis({
      url,
      token,
    });
  }

  async onModuleInit() {
    // Test Redis connection on startup
    try {
      await this.redis.ping();
      console.log('✅ Redis connected successfully');
    } catch (error) {
      console.error('❌ Redis connection failed:', error);
    }
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    try {
      if (ttlSeconds) {
        await this.redis.set(key, value, { ex: ttlSeconds });
      } else {
        await this.redis.set(key, value);
      }
      console.log(`✅ Redis SET: ${key}`);
    } catch (error) {
      console.error(`❌ Redis SET failed for ${key}:`, error);
      throw error;
    }
  }

  async get(key: string): Promise<string | null> {
    try {
      const value = await this.redis.get(key);
      console.log(`✅ Redis GET: ${key} →`, typeof value, value);

      // Upstash might return parsed object or string
      if (value === null || value === undefined) {
        return null;
      }

      // If already a string, return as is
      if (typeof value === 'string') {
        return value;
      }

      // If object (Upstash auto-parsed), stringify it back
      return JSON.stringify(value);
    } catch (error) {
      console.error(`❌ Redis GET failed for ${key}:`, error);
      throw error;
    }
  }

  async del(key: string): Promise<void> {
    try {
      await this.redis.del(key);
      console.log(`✅ Redis DEL: ${key}`);
    } catch (error) {
      console.error(`❌ Redis DEL failed for ${key}:`, error);
      throw error;
    }
  }

  async exists(key: string): Promise<boolean> {
    try {
      const result = await this.redis.exists(key);
      return result === 1;
    } catch (error) {
      console.error(`❌ Redis EXISTS failed for ${key}:`, error);
      throw error;
    }
  }
}
