import { connectRun } from './client/connect';
import { Ledger } from './state/ledger';
import { LightningNode } from './payments/lightning';
import { secretsLoad } from './core/secrets';
import { Stats, statsStored } from './state/stats';
import { withdrawRun } from './payments/withdraw';
import { McpCliCommand, McpCliInput, McpWithdrawResult } from './types';

const
    /** Cli usage text */
    cliUsage = [
        `degreesign-mcp <domain>`,
        `degreesign-mcp <domain> --balance | --pricing | --tools`,
        `degreesign-mcp <domain> --forget`,
        `degreesign-mcp <domain> --manifest <url>`,
        `degreesign-mcp stats --storage <dir>`,
        `degreesign-mcp withdraw --storage <dir> --sats <amount>`
        + ` --to <address> [--fee-rate <sat/vB>]`,
    ].join(`\n`),
    /** Flag value */
    cliFlag = ({ args, flag }: { args: string[], flag: string }):
        string | undefined => {
        const index = args.indexOf(flag);
        if (index == -1) return;
        return args[index + 1];
    },
    /** Parse cli arguments */
    cliParse = ({ argv }: { argv: string[] }): McpCliInput | undefined => {
        const
            command = argv[0],
            args = argv.slice(1),
            storage = cliFlag({ args, flag: `--storage` });
        if (!command) return;

        if (command == McpCliCommand.stats)
            return storage ? { command, storage } : undefined;

        if (command == McpCliCommand.withdraw) {
            if (!storage) return;
            const feeRate = Number(cliFlag({ args, flag: `--fee-rate` }));
            return {
                command,
                storage,
                amountSat: Number(cliFlag({ args, flag: `--sats` })),
                address: cliFlag({ args, flag: `--to` }) || ``,
                feeRateSatByte: feeRate > 0 ? feeRate : undefined,
            };
        };

        return {
            command: McpCliCommand.connect,
            connect: {
                target: command,
                manifestUrl: cliFlag({ args, flag: `--manifest` }),
                balance: args.includes(`--balance`),
                pricing: args.includes(`--pricing`),
                tools: args.includes(`--tools`),
                forget: args.includes(`--forget`),
            },
        };
    },
    /** Run one cli command */
    cliRun = async (): Promise<void> => {
        const input = cliParse({ argv: process.argv.slice(2) });
        if (!input) {
            console.error(cliUsage);
            process.exitCode = 1;
            return;
        };

        if (input.command == McpCliCommand.connect) {
            await connectRun({ options: input.connect });
            return;
        };

        const
            ledger = new Ledger({
                storageDir: input.storage,
                hmacSecret: secretsLoad({
                    storageDir: input.storage,
                }).hmacSecret,
            }),
            counters = new Stats({ storageDir: input.storage }),
            node = new LightningNode({ retryMs: 60000 });

        if (input.command == McpCliCommand.stats) {
            const names = new Set<string>();
            for (const tool in counters.snapshot().tools) names.add(tool);
            for (const client of ledger.rows())
                for (const tool in client.tools) names.add(tool);

            console.log(JSON.stringify(
                statsStored({
                    names: [...names],
                    ledger,
                    stats: counters,
                    node,
                }),
                null,
                2,
            ));
            counters.flush();
            return;
        };

        const result: McpWithdrawResult = withdrawRun({
            input: {
                amountSat: input.amountSat || 0,
                address: input.address || ``,
                feeRateSatByte: input.feeRateSatByte,
            },
            deps: {
                storageDir: input.storage,
                maxTimeSeconds: 60,
                stats: counters,
                node,
            },
        });
        counters.flush();
        console.log(JSON.stringify(result, null, 2));
        if (!result.ok) process.exitCode = 1;
    };

if (require.main === module) cliRun().catch((e) => {
    console.error(`${e?.message || e}`);
    process.exitCode = 1;
});

export {
    cliParse,
    cliRun,
};
