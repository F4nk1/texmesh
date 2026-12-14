import type { Context } from 'hono';
import { ApiHttpError } from './context.js';

interface Bucket {
  count: number;
  resetAt: number;
}

/**
 * Lightweight sliding-window in-memory rate limiter for Edge auth endpoints.
 * Protects Cloudflare Workers CPU quota against brute-force login/register floods.
 */
export class AuthRateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly maxRequests: number;
  private readonly windowMs: number;

  constructor(maxRequests: number = 25, windowMs: number = 60_000) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  public check(c: Context, scope: string): void {
    const ip =
      c.req.header('cf-connecting-ip') ||
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
      'local';
    const key = `${scope}:${ip}`;
    const now = Date.now();

    if (this.buckets.size > 2000) {
      for (const [k, b] of this.buckets.entries()) {
        if (b.resetAt <= now) this.buckets.delete(k);
      }
    }

    const existing = this.buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      this.buckets.set(key, { count: 1, resetAt: now + this.windowMs });
      return;
    }

    existing.count += 1;
    if (existing.count > this.maxRequests) {
      throw new ApiHttpError(
        429,
        'INTERNAL_ERROR',
        undefined,
        'Too many authentication attempts. Please wait a minute and try again.'
      );
    }
  }
}
