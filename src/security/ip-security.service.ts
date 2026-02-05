import { Injectable, ForbiddenException } from '@nestjs/common';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class IpSecurityService {
  private readonly IP_ATTEMPTS_PREFIX = 'login:ip:';
  private readonly IP_BLOCKED_PREFIX = 'blocked:ip:';

  private readonly MAX_FAILED_ATTEMPTS = 7;
  private readonly ATTEMPTS_WINDOW_SECONDS = 30 * 60; // 30 minutes
  private readonly BLOCK_DURATION_SECONDS = 2 * 60 * 60; // 2 hours

  // Whitelisted IP ranges (never block these)
  private readonly WHITELISTED_PREFIXES: string[] = [
    // Private networks (college internal)
    '10.',
    '172.16.',
    '172.17.',
    '172.18.',
    '172.19.',
    '172.20.',
    '172.21.',
    '172.22.',
    '172.23.',
    '172.24.',
    '172.25.',
    '172.26.',
    '172.27.',
    '172.28.',
    '172.29.',
    '172.30.',
    '172.31.',
    '192.168.',
    // Localhost
    '127.0.0.1',
    '::1',
    // Add your college's public IP range here if needed:
    // '203.45.67.',
  ];

  constructor(private redis: RedisService) {}

  /**
   * Check if IP is whitelisted (never block)
   */
  private isWhitelisted(ip: string): boolean {
    return this.WHITELISTED_PREFIXES.some((prefix) => ip.startsWith(prefix));
  }

  /**
   * Check if IP is blocked
   */
  async isIpBlocked(
    ip: string,
  ): Promise<{ blocked: boolean; remainingSeconds?: number }> {
    // Never block whitelisted IPs
    if (this.isWhitelisted(ip)) {
      return { blocked: false };
    }

    const blockKey = `${this.IP_BLOCKED_PREFIX}${ip}`;
    const isBlocked = await this.redis.exists(blockKey);

    if (isBlocked) {
      const remainingSeconds = await this.redis.ttl(blockKey);
      console.log(
        `🚫 IP ${ip} is blocked for ${remainingSeconds} more seconds`,
      );
      return { blocked: true, remainingSeconds };
    }

    return { blocked: false };
  }

  /**
   * Record a failed login attempt
   */
  async recordFailedAttempt(ip: string, email: string): Promise<void> {
    // Skip tracking for whitelisted IPs
    if (this.isWhitelisted(ip)) {
      console.log(
        `⚠️ Failed login from whitelisted IP ${ip} for ${email} (rate limit only)`,
      );
      return;
    }

    const attemptsKey = `${this.IP_ATTEMPTS_PREFIX}${ip}`;
    const attempts = await this.redis.incr(attemptsKey);

    if (attempts === 1) {
      await this.redis.expire(attemptsKey, this.ATTEMPTS_WINDOW_SECONDS);
    }

    console.log(
      `⚠️ Failed login from IP ${ip} for ${email}: ${attempts}/${this.MAX_FAILED_ATTEMPTS}`,
    );

    if (attempts >= this.MAX_FAILED_ATTEMPTS) {
      await this.blockIp(ip, email);
    }
  }

  /**
   * Block an IP address
   */
  private async blockIp(ip: string, lastEmail: string): Promise<void> {
    const blockKey = `${this.IP_BLOCKED_PREFIX}${ip}`;

    await this.redis.set(
      blockKey,
      JSON.stringify({
        blockedAt: new Date().toISOString(),
        reason: 'Too many failed login attempts',
        lastTargetedEmail: lastEmail,
      }),
      this.BLOCK_DURATION_SECONDS,
    );

    console.log(
      `🚫 IP BLOCKED: ${ip} | Target: ${lastEmail} | Duration: 2 hours | Time: ${new Date().toISOString()}`,
    );
  }

  /**
   * Clear failed attempts on successful login
   */
  async clearFailedAttempts(ip: string): Promise<void> {
    if (this.isWhitelisted(ip)) return;

    const attemptsKey = `${this.IP_ATTEMPTS_PREFIX}${ip}`;
    await this.redis.del(attemptsKey);
    console.log(`✅ Cleared failed attempts for IP ${ip}`);
  }

  /**
   * Throw exception if IP is blocked
   */
  async checkAndThrowIfBlocked(ip: string): Promise<void> {
    const { blocked, remainingSeconds } = await this.isIpBlocked(ip);

    if (blocked) {
      const remainingMinutes = Math.ceil((remainingSeconds || 0) / 60);
      throw new ForbiddenException(
        `Too many failed login attempts. Please try again in ${remainingMinutes} minutes.`,
      );
    }
  }

  /**
   * Manually unblock an IP (admin use)
   */
  async unblockIp(ip: string): Promise<void> {
    const blockKey = `${this.IP_BLOCKED_PREFIX}${ip}`;
    const attemptsKey = `${this.IP_ATTEMPTS_PREFIX}${ip}`;

    await this.redis.del(blockKey);
    await this.redis.del(attemptsKey);

    console.log(`✅ IP ${ip} has been unblocked manually`);
  }
}
