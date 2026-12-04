import {
    existsSync,
    mkdirSync,
    readFileSync,
    renameSync,
    writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { tN } from '@degreesign/utils';
import {
    McpFile,
    McpLedger,
    McpNode,
    McpStatsData,
    McpStatsDeps,
    McpStatsFile,
    McpStatsStore,
    McpStatsStored,
    McpStatsToolCounter,
    McpStatsToolUsage,
    McpUserStats,
} from '../types';

const
    /** Snapshot delay (ms) */
    statsFlushMs = 15000,
    /** Empty counters */
    statsDefault = (): McpStatsFile => ({
        since: tN(),
        calls: {
            free: 0,
            failed: 0,
            refunded: 0,
        },
        tools: {},
        withdrawals: {
            count: 0,
            totalSat: 0,
        },
    });

class Stats implements McpStatsStore {
    private readonly file: string;

    private readonly data: McpStatsFile;

    private readonly timer: ReturnType<typeof setInterval>;

    constructor({ storageDir }: { storageDir: string }) {
        mkdirSync(storageDir, { recursive: true });
        this.file = join(storageDir, McpFile.stats);
        this.data = statsDefault();

        if (existsSync(this.file)) {
            try {
                const parsed = JSON.parse(
                    readFileSync(this.file, `utf8`),
                ) as McpStatsFile;
                if (typeof parsed?.since == `number`) {
                    this.data.since = parsed.since;
                    this.data.calls.free = parsed.calls?.free || 0;
                    this.data.calls.failed = parsed.calls?.failed || 0;
                    this.data.calls.refunded = parsed.calls?.refunded || 0;
                    this.data.withdrawals.count =
                        parsed.withdrawals?.count || 0;
                    this.data.withdrawals.totalSat =
                        parsed.withdrawals?.totalSat || 0;
                    this.data.withdrawals.last = parsed.withdrawals?.last;
                    for (const tool in parsed.tools || {}) {
                        this.data.tools[tool] = {
                            free: parsed.tools[tool]?.free || 0,
                            failed: parsed.tools[tool]?.failed || 0,
                            refunded: parsed.tools[tool]?.refunded || 0,
                        };
                    };
                };
            } catch {
                console.log(`stats snapshot skipped`, this.file);
            };
        };

        this.timer = setInterval(() => this.flush(), statsFlushMs);
        this.timer.unref();
    }

    /** Tool counter row */
    private counter({ tool }: { tool: string }): McpStatsToolCounter {
        const existing = this.data.tools[tool];
        if (existing) return existing;
        const created: McpStatsToolCounter = {
            free: 0,
            failed: 0,
            refunded: 0,
        };
        this.data.tools[tool] = created;
        return created;
    }

    /** Count a free call */
    recordFree({ tool }: { tool: string }) {
        this.data.calls.free++;
        this.counter({ tool }).free++;
    }

    /** Count a failed call */
    recordFailed({ tool }: { tool: string }) {
        this.data.calls.failed++;
        this.counter({ tool }).failed++;
    }

    /** Count a refund */
    recordRefund({ tool }: { tool: string }) {
        this.data.calls.refunded++;
        this.counter({ tool }).refunded++;
    }

    /** Count a withdrawal */
    recordWithdraw({ amountSat }: { amountSat: number }) {
        this.data.withdrawals.count++;
        this.data.withdrawals.totalSat += amountSat;
        this.data.withdrawals.last = tN();
    }

    /** Current counters */
    snapshot(): McpStatsFile {
        const
            tools: McpStatsFile[`tools`] = {};
        for (const tool in this.data.tools)
            tools[tool] = { ...this.data.tools[tool] };
        return {
            since: this.data.since,
            calls: { ...this.data.calls },
            tools,
            withdrawals: { ...this.data.withdrawals },
        };
    }

    /** Persist counters */
    flush() {
        try {
            const temp = `${this.file}.tmp`;
            writeFileSync(temp, JSON.stringify(this.data));
            renameSync(temp, this.file);
        } catch (e) {
            console.log(`stats snapshot failed`, this.file, e);
        };
    }

    /** Stop the snapshot timer */
    stop() {
        clearInterval(this.timer);
        this.flush();
    }
}

const
    /** Tool usage rows */
    statsUsage = ({ names, ledger, stats }: {
        names: string[],
        ledger: McpLedger,
        stats: McpStatsStore,
    }): McpStatsToolUsage[] => {
        const
            rows: McpStatsToolUsage[] = [],
            counters = stats.snapshot(),
            clients = ledger.rows();

        for (const name of names) {
            const
                counter = counters.tools[name] || {
                    free: 0,
                    failed: 0,
                    refunded: 0,
                },
                usage: McpStatsToolUsage = {
                    name,
                    calls: counter.free,
                    free: counter.free,
                    paid: 0,
                    spent: 0,
                };
            for (const client of clients) {
                const used = client.tools[name];
                if (!used) continue;
                usage.paid += used.calls;
                usage.spent += used.spent;
            };
            usage.calls += usage.paid;
            rows.push(usage);
        };
        return rows;
    },
    /** Stored stats view */
    statsStored = ({ names, ledger, stats, node }: {
        names: string[],
        ledger: McpLedger,
        stats: McpStatsStore,
        node?: McpNode,
    }): McpStatsStored => {
        const
            counter = stats.snapshot(),
            totals = ledger.totals(),
            clients = ledger.rows(),
            users: McpUserStats[] = [],
            funds = node?.client()?.fundsBalance();

        let paid = 0;
        for (const client of clients) {
            paid += client.calls;
            users.push({
                clientId: client.clientId,
                name: client.name,
                balance: client.balance,
                bought: client.bought,
                spent: client.spent,
                calls: client.calls,
                last: client.last
                    ? new Date(client.last).toISOString()
                    : undefined,
            });
        };
        users.sort((a, b) =>
            `${b.last || ``}`.localeCompare(`${a.last || ``}`)
        );

        return {
            calls: {
                total: counter.calls.free + paid,
                free: counter.calls.free,
                paid,
                failed: counter.calls.failed,
                refunded: counter.calls.refunded,
            },
            credits: {
                sold: totals.sold,
                spent: totals.spent,
                balance: totals.balance,
            },
            users: {
                count: users.length,
                rows: users,
            },
            toolsUsage: statsUsage({ names, ledger, stats }),
            withdrawals: {
                count: counter.withdrawals.count,
                totalSat: counter.withdrawals.totalSat,
                last: counter.withdrawals.last
                    ? new Date(counter.withdrawals.last).toISOString()
                    : undefined,
            },
            node: funds
                ? {
                    balanceSat: funds.balanceSat,
                    feeCreditSat: funds.feeCreditSat,
                }
                : undefined,
            since: new Date(counter.since).toISOString(),
            updated: new Date(tN()).toISOString(),
        };
    },
    /** Admin stats view */
    statsRead = ({ settings, catalog, ledger, stats, node }: McpStatsDeps):
        McpStatsData => ({
        ...statsStored({
            names: catalog.tools.map(tool => tool.name),
            ledger,
            stats,
            node,
        }),
        service: settings.service,
        publicUrl: settings.publicUrl,
        tools: {
            total: catalog.tools.length,
            free: catalog.tools.filter(tool => !tool.requiresPayment).length,
            paid: catalog.tools.filter(tool => tool.requiresPayment).length,
        },
    });

export {
    Stats,
    statsRead,
    statsStored,
};
