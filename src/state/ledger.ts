import { randomUUID } from 'node:crypto';
import {
    appendFileSync,
    mkdirSync,
    readdirSync,
    readFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { genAPI } from '@degreesign/server';
import { tN } from '@degreesign/utils';
import {
    McpBalanceData,
    McpBalanceToolUsage,
    McpClientState,
    McpCreditTotals,
    McpFile,
    McpLedger,
    McpLedgerLine,
    McpLedgerTag,
    McpPackRes,
    McpToolUsage,
} from '../types';
import { authHash, authHmac } from '../core/auth';

const
    /** Ledger file extension */
    ledgerExt = `.jsonl`,
    /** Client id shape */
    clientIdPattern = /^[a-zA-Z0-9_]+$/,
    /** Safe client id */
    clientIdOf = ({ clientId }: { clientId: string }): string =>
        `${clientId || ``}`.replace(/[^a-zA-Z0-9_]/g, ``,
    );

class Ledger implements McpLedger {
    private readonly folder: string;

    private readonly secret: string;

    private readonly clients = new Map<string, McpClientState>();

    private readonly keys = new Map<string, string>();

    constructor({ storageDir, hmacSecret }: {
        storageDir: string,
        hmacSecret: string,
    }) {
        this.folder = join(storageDir, McpFile.ledger);
        this.secret = hmacSecret;
        this.load();
    }

    /** Replay every ledger file */
    private load() {
        mkdirSync(this.folder, { recursive: true });
        for (const file of readdirSync(this.folder)) {
            if (!file.endsWith(ledgerExt)) continue;
            const clientId = file.slice(0, -ledgerExt.length);
            if (!clientIdPattern.test(clientId)) continue;
            let text = ``;
            try {
                text = readFileSync(join(this.folder, file), `utf8`);
            } catch {
                continue;
            };
            for (const row of text.split(`\n`)) {
                const line = row.trim();
                if (!line) continue;
                let entry: McpLedgerLine;
                try {
                    entry = JSON.parse(line) as McpLedgerLine;
                } catch {
                    continue;
                };
                if (typeof entry?.c != `number` || !entry.c) continue;
                this.apply({ clientId, line: entry });
            };
        };
    }

    /** Apply one line to memory */
    private apply({ clientId, line }: {
        clientId: string,
        line: McpLedgerLine,
    }) {
        const
            state = this.clients.get(clientId) || {
                clientId,
                balance: 0,
                bought: 0,
                spent: 0,
                calls: 0,
                last: 0,
                tools: {},
            },
            tool = line.tool ? state.tools[line.tool] || {
                calls: 0,
                spent: 0,
            } : undefined;

        state.balance += line.c;
        if (line.key) {
            state.bought += line.c;
            if (line.name) state.name = line.name;
            this.keys.set(line.key, clientId);
        };
        if (tool && line.tool) {
            if (line.c < 0) {
                state.spent -= line.c;
                state.calls++;
                tool.calls++;
                tool.spent -= line.c;
            } else {
                state.spent -= line.c;
                tool.spent -= line.c;
                if (state.spent < 0) state.spent = 0;
                if (tool.spent < 0) tool.spent = 0;
            };
            state.tools[line.tool] = tool;
        };
        if (line.t > state.last) state.last = line.t;
        this.clients.set(clientId, state);
    }

    /** Append one line */
    private append({ clientId, line }: {
        clientId: string,
        line: McpLedgerLine,
    }): boolean {
        try {
            appendFileSync(
                join(this.folder, `${clientId}${ledgerExt}`),
                `${JSON.stringify(line)}\n`,
            );
            return true;
        } catch (e) {
            console.log(`ledger append failed`, clientId, e);
            return false;
        };
    }

    /** Client id behind a key */
    clientIdOfKey({ key }: { key: string }): string | undefined {
        return this.keys.get(authHash({ value: key }));
    }

    /** Client hmac */
    hmacOf({ clientId }: { clientId: string }): string {
        return authHmac({ secret: this.secret, clientId });
    }

    /** Mint a key and grant credits */
    grant({ credits, name, bearer }: {
        credits: number,
        name?: string,
        bearer?: boolean,
    }): McpPackRes | undefined {
        const
            clientId = `mcp_${genAPI(12)}`,
            key = bearer ? `ds_${randomUUID()}` : `mcp_${genAPI(24)}`,
            line: McpLedgerLine = {
                t: tN(),
                c: credits,
                key: authHash({ value: key }),
                name: name || McpLedgerTag.pack,
            };
        if (!this.append({ clientId, line })) return;
        this.apply({ clientId, line });
        return {
            credits,
            key,
            hmac: this.hmacOf({ clientId }),
        };
    }

    /** Debit credits */
    charge({ clientId, credits, tool }: {
        clientId: string,
        credits: number,
        tool: string,
    }): boolean {
        const state = this.clients.get(clientIdOf({ clientId }));
        if (!credits || !state || state.balance < credits) return false;
        const line: McpLedgerLine = { t: tN(), c: -credits, tool };
        if (!this.append({ clientId: state.clientId, line })) return false;
        this.apply({ clientId: state.clientId, line });
        return true;
    }

    /** Refund credits */
    refund({ clientId, credits, tool }: {
        clientId: string,
        credits: number,
        tool: string,
    }): boolean {
        const state = this.clients.get(clientIdOf({ clientId }));
        if (!credits || !state) return false;
        const line: McpLedgerLine = { t: tN(), c: credits, tool };
        if (!this.append({ clientId: state.clientId, line })) return false;
        this.apply({ clientId: state.clientId, line });
        return true;
    }

    /** One client balance */
    balance({ clientId }: { clientId: string }): McpBalanceData {
        const
            state = this.clients.get(clientIdOf({ clientId })),
            tools: McpBalanceToolUsage[] = [];
        if (!state) return {
            authenticated: false,
            balance: 0,
            bought: 0,
            spent: 0,
            calls: 0,
            tools,
        };
        for (const name in state.tools) {
            const tool: McpToolUsage = state.tools[name] || {
                calls: 0,
                spent: 0,
            };
            tools.push({
                name,
                calls: tool.calls,
                spent: tool.spent,
            });
        };
        return {
            authenticated: true,
            clientId: state.clientId,
            name: state.name,
            balance: state.balance,
            bought: state.bought,
            spent: state.spent,
            calls: state.calls,
            last: state.last ? new Date(state.last).toISOString() : undefined,
            tools,
        };
    }

    /** Every client state */
    rows(): McpClientState[] {
        return [...this.clients.values()];
    }

    /** Credit totals */
    totals(): McpCreditTotals {
        const totals: McpCreditTotals = {
            sold: 0,
            spent: 0,
            balance: 0,
        };
        for (const state of this.clients.values()) {
            totals.sold += state.bought;
            totals.spent += state.spent;
            totals.balance += state.balance;
        };
        return totals;
    }
}

export {
    Ledger,
};
