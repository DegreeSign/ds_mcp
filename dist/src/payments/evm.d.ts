import type { LN402Store } from '@coinexams/lightning';
import { McpAccept, McpEvmSettleRes, McpEvmSettler, McpSettings } from '../types';
declare class EvmSettler implements McpEvmSettler {
    private readonly settings;
    private readonly store;
    private readonly facilitator;
    private networks;
    private retryAt;
    constructor({ settings, store }: {
        settings: McpSettings;
        store: LN402Store;
    });
    /** Accept for one resolved row */
    private acceptOf;
    /** Networks listed by the facilitator */
    private live;
    /** Live accepts for a pack */
    accepts(): Promise<McpAccept[]>;
    /** Verify then settle a signed accept */
    settle({ header }: {
        header: string;
    }): Promise<McpEvmSettleRes>;
}
export { EvmSettler, };
