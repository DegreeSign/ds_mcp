import { startLightning } from '@coinexams/lightning';
import { tN } from '@degreesign/utils';
import { McpLightningClient, McpNode } from '../types';

class LightningNode implements McpNode {
    private readonly retryMs: number;

    private node: McpLightningClient | undefined;

    private retryAt = 0;

    constructor({ retryMs }: { retryMs: number }) {
        this.retryMs = retryMs;
    }

    /** Node reachable flag */
    ready(): boolean {
        return !!this.node;
    }

    /** Node client, started on demand */
    client(): McpLightningClient | undefined {
        if (this.node) return this.node;
        if (tN() < this.retryAt) return;

        // no nostr keys needed here
        this.node = startLightning({} as Parameters<typeof startLightning>[0]);
        if (!this.node) this.retryAt = tN() + this.retryMs;
        return this.node;
    }
}

export {
    LightningNode,
};
