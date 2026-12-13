import { McpBalanceData, McpClientState, McpCreditTotals, McpLedger, McpPackRes } from '../types';
declare class Ledger implements McpLedger {
    private readonly folder;
    private readonly secret;
    private readonly clients;
    private readonly keys;
    constructor({ storageDir, hmacSecret }: {
        storageDir: string;
        hmacSecret: string;
    });
    /** Replay every ledger file */
    private load;
    /** Apply one line to memory */
    private apply;
    /** Append one line */
    private append;
    /** Client id behind a key */
    clientIdOfKey({ key }: {
        key: string;
    }): string | undefined;
    /** Client hmac */
    hmacOf({ clientId }: {
        clientId: string;
    }): string;
    /** Mint a key and grant credits */
    grant({ credits, name, bearer }: {
        credits: number;
        name?: string;
        bearer?: boolean;
    }): McpPackRes | undefined;
    /** Debit credits */
    charge({ clientId, credits, tool }: {
        clientId: string;
        credits: number;
        tool: string;
    }): boolean;
    /** Refund credits */
    refund({ clientId, credits, tool }: {
        clientId: string;
        credits: number;
        tool: string;
    }): boolean;
    /** One client balance */
    balance({ clientId }: {
        clientId: string;
    }): McpBalanceData;
    /** Every client state */
    rows(): McpClientState[];
    /** Credit totals */
    totals(): McpCreditTotals;
}
export { Ledger, };
