import { McpCliInput } from './types';
declare const 
/** Parse cli arguments */
cliParse: ({ argv }: {
    argv: string[];
}) => McpCliInput | undefined, 
/** Run one cli command */
cliRun: () => Promise<void>;
export { cliParse, cliRun, };
