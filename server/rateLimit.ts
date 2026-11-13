import type { Request, Response, NextFunction } from 'express';

interface Bucket { count: number; reset: number }

/** Small fixed-window in-memory rate limiter (per process). */
export function rateLimit(opts: {
  windowMs: number;
  max: number;
  key?: (req: Request) => string;
  message?: string;
}) {
  const store = new Map<string, Bucket>();
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [k, b] of store) if (b.reset <= now) store.delete(k);
  }, Math.max(10_000, opts.windowMs));
  sweep.unref?.();

  return (req: Request, res: Response, next: NextFunction) => {
    const key = (opts.key ? opts.key(req) : req.user?.uid || req.ip || 'anon') as string;
    const now = Date.now();
    let b = store.get(key);
    if (!b || b.reset <= now) {
      b = { count: 0, reset: now + opts.windowMs };
      store.set(key, b);
    }
    b.count++;
    res.setHeader('X-RateLimit-Limit', String(opts.max));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, opts.max - b.count)));
    if (b.count > opts.max) {
      res.setHeader('Retry-After', String(Math.ceil((b.reset - now) / 1000)));
      return res.status(429).json({ error: opts.message || 'Too many requests. Please slow down.' });
    }
    next();
  };
}

/** Token bucket used for in-game chat throttling. */
export class TokenBucket {
  private tokens: number;
  private last = Date.now();
  constructor(private capacity: number, private refillPerSec: number) {
    this.tokens = capacity;
  }
  take(): boolean {
    const now = Date.now();
    this.tokens = Math.min(this.capacity, this.tokens + ((now - this.last) / 1000) * this.refillPerSec);
    this.last = now;
    if (this.tokens >= 1) {
      this.tokens -= 1;
      return true;
    }
    return false;
  }
}
