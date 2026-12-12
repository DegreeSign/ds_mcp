import { connectRun } from './client/connect';
import { McpCliCommand, McpCliInput } from './types';

const
    /** Cli usage text */
    cliUsage = [
        `degreesign-mcp <domain>`,
        `degreesign-mcp <domain> --balance | --pricing | --tools`,
        `degreesign-mcp <domain> --forget`,
        `degreesign-mcp <domain> --manifest <url>`,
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
            args = argv.slice(1);
        if (!command) return;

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

        await connectRun({ options: input.connect });
    };

if (require.main === module) cliRun().catch((e) => {
    console.error(`${e?.message || e}`);
    process.exitCode = 1;
});

export {
    cliParse,
    cliRun,
};
