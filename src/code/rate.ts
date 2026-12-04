import { tN } from '@degreesign/utils';
import { McpRateGuard, McpRateWindow } from '../types';

const
    /** Live window cap */
    rateMaxWindows = 5000;

class RateLimiter implements McpRateGuard {
    private readonly windows = new Map<string, McpRateWindow>();

    private widest = 0;

    /** Take one request from a window */
    allow({ key, max, windowMs }: {
        key: string,
        max: number,
        windowMs: number,
    }): boolean {
        const
            now = tN(),
            window = this.windows.get(key);
        if (windowMs > this.widest) this.widest = windowMs;

        if (window && now - window.start < windowMs) {
            if (window.count >= max) return false;
            window.count++;
            return true;
        };

        if (!window && this.windows.size >= rateMaxWindows) {
            for (const [rateKey, rate] of this.windows)
                if (now - rate.start >= this.widest)
                    this.windows.delete(rateKey);
            if (this.windows.size >= rateMaxWindows) return false;
        };

        this.windows.set(key, {
            start: now,
            count: 1,
        });
        return true;
    }
}

export {
    RateLimiter,
};
