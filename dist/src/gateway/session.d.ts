import type { ServerResponse } from 'node:http';
import { McpRequest, McpSessionDeps, McpSessionOpen } from '../types';
declare const 
/** Open a top-up session */
sessionOpen: ({ deps, ips, fp }: {
    deps: McpSessionDeps;
    ips: string;
    fp?: string;
}) => McpSessionOpen, 
/** Top-up route */
sessionProcess: ({ deps, req, res, ips }: {
    deps: McpSessionDeps;
    req: McpRequest;
    res: ServerResponse;
    ips: string;
}) => void;
export { sessionOpen, sessionProcess, };
