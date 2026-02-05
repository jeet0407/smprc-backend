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

      if (value === null || value === undefined) {
        return null;
      }

      if (typeof value === 'string') {
        return value;
      }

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

  // ============ NEW METHODS FOR IP BLOCKING ============

  async incr(key: string): Promise<number> {
    try {
      const result = await this.redis.incr(key);
      console.log(`✅ Redis INCR: ${key} → ${result}`);
      return result;
    } catch (error) {
      console.error(`❌ Redis INCR failed for ${key}:`, error);
      throw error;
    }
  }

  async expire(key: string, ttlSeconds: number): Promise<void> {
    try {
      await this.redis.expire(key, ttlSeconds);
      console.log(`✅ Redis EXPIRE: ${key} → ${ttlSeconds}s`);
    } catch (error) {
      console.error(`❌ Redis EXPIRE failed for ${key}:`, error);
      throw error;
    }
  }

  async ttl(key: string): Promise<number> {
    try {
      const result = await this.redis.ttl(key);
      return result;
    } catch (error) {
      console.error(`❌ Redis TTL failed for ${key}:`, error);
      throw error;
    }
  }
}
