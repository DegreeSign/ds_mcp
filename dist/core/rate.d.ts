import { McpRateGuard } from '../types';
declare class RateLimiter implements McpRateGuard {
    private readonly windows;
    private widest;
    /** Take one request from a window */
    allow({ key, max, windowMs }: {
        key: string;
        max: number;
        windowMs: number;
    }): boolean;
}
export { RateLimiter, };
