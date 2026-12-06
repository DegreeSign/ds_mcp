import { McpLightningClient, McpNode } from '../types';
declare class LightningNode implements McpNode {
    private readonly retryMs;
    private node;
    private retryAt;
    constructor({ retryMs }: {
        retryMs: number;
    });
    /** Node reachable flag */
    ready(): boolean;
    /** Node client, started on demand */
    client(): McpLightningClient | undefined;
}
export { LightningNode, };
