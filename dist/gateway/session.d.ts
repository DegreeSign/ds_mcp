import type { ServerResponse } from 'node:http';
import { McpRequest, McpSessionDeps } from '../types';
declare const 
/** Top-up route */
sessionProcess: ({ deps, req, res, ips }: {
    deps: McpSessionDeps;
    req: McpRequest;
    res: ServerResponse;
    ips: string;
}) => void;
export { sessionProcess, };
