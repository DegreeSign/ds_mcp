import type { ServerResponse } from 'node:http';
import type { LN402Requirements } from '@coinexams/lightning';
import { McpAccept, McpPackDeps, McpRequest, McpSettings } from '../types';
declare const 
/** Lightning accept from node requirements */
packLightningAccept: ({ requirements, credits }: {
    requirements: LN402Requirements;
    credits: number;
}) => McpAccept, 
/** Pack resource url */
packUrlOf: ({ settings }: {
    settings: McpSettings;
}) => string, 
/** Sell one credit pack */
packProcess: ({ deps, req, res, ips }: {
    deps: McpPackDeps;
    req: McpRequest;
    res: ServerResponse;
    ips: string;
}) => Promise<void>;
export { packLightningAccept, packProcess, packUrlOf, };
