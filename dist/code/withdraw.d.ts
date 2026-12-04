import { McpWithdrawDeps, McpWithdrawInput, McpWithdrawResult } from '../types';
declare const 
/** Send node funds */
withdrawRun: ({ input, deps }: {
    input: McpWithdrawInput;
    deps: McpWithdrawDeps;
}) => McpWithdrawResult;
export { withdrawRun, };
