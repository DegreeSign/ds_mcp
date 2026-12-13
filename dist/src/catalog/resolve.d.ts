import { McpResolver, McpTool, McpToolRunFn } from '../types';
declare const 
/** Pick the runner for a tool */
toolRunner: ({ tool, resolve, origin }: {
    tool: McpTool;
    resolve?: McpResolver;
    origin?: string;
}) => McpToolRunFn, 
/** Route to a named handler */
toolRouter: ({ handlers }: {
    handlers: {
        [name: string]: McpToolRunFn;
    };
}) => McpResolver;
export { toolRouter, toolRunner, };
