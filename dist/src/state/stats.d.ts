import { McpLedger, McpNode, McpStatsData, McpStatsDeps, McpStatsFile, McpStatsStore, McpStatsStored } from '../types';
declare class Stats implements McpStatsStore {
    private readonly file;
    private readonly data;
    private readonly timer;
    constructor({ storageDir }: {
        storageDir: string;
    });
    /** Tool counter row */
    private counter;
    /** Count a free call */
    recordFree({ tool }: {
        tool: string;
    }): void;
    /** Count a failed call */
    recordFailed({ tool }: {
        tool: string;
    }): void;
    /** Count a refund */
    recordRefund({ tool }: {
        tool: string;
    }): void;
    /** Count a withdrawal */
    recordWithdraw({ amountSat }: {
        amountSat: number;
    }): void;
    /** Current counters */
    snapshot(): McpStatsFile;
    /** Persist counters */
    flush(): void;
    /** Stop the snapshot timer */
    stop(): void;
}
declare const 
/** Stored stats view */
statsStored: ({ names, ledger, stats, node }: {
    names: string[];
    ledger: McpLedger;
    stats: McpStatsStore;
    node?: McpNode;
}) => McpStatsStored, 
/** Admin stats view */
statsRead: ({ settings, catalog, ledger, stats, node }: McpStatsDeps) => McpStatsData;
export { Stats, statsRead, statsStored, };
