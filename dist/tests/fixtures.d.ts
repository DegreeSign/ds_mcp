import type { ServerResponse } from 'node:http';
import { McpInstall, McpJsonObject, McpNode, McpResolver, McpServerConfig, McpSettings, McpTool, McpToolDefinition } from '../src/types';
import type { FixtureClient, FixtureFacilitator, FixtureOrigin, FixtureResRecord } from './types';
declare const 
/** Load the esm curve */
fixtureInit: () => Promise<void>, 
/** Temp folder */
fixtureDir: () => string, 
/** Json of a text */
fixtureJson: <T>(text?: string) => T | undefined, 
/** Hash of a value */
fixtureHash: (value: string | Buffer) => string, 
/** Fake lightning client */
fixtureClient: () => FixtureClient, 
/** Fake node wrapper */
fixtureNode: ({ fake }: {
    fake: FixtureClient;
}) => McpNode, 
/** Offline node */
fixtureNodeOff: () => McpNode, 
/** Response stub */
fixtureRes: () => {
    record: FixtureResRecord;
    res: ServerResponse;
}, 
/** Tool fixture */
fixtureTools: () => McpToolDefinition[], 
/** Config fixture */
fixtureConfig: ({ storageDir, port, tools, payment, origin, resolve, install, facilitator }: {
    storageDir: string;
    port?: number;
    tools?: McpTool[];
    payment?: McpServerConfig[`payment`];
    origin?: string;
    resolve?: McpResolver;
    install?: McpInstall;
    facilitator?: string;
}) => McpServerConfig, 
/** Settings fixture */
fixtureSettings: ({ storageDir, evm }: {
    storageDir: string;
    evm?: string;
}) => McpSettings, 
/** Mock facilitator */
fixtureFacilitator: ({ network, payTo, amount }: {
    network: string;
    payTo: string;
    amount: string;
}) => Promise<FixtureFacilitator>, 
/** Mock data origin */
fixtureOrigin: () => Promise<FixtureOrigin>, 
/** Tool call body */
fixtureToolBody: ({ name, args, id }: {
    name: string;
    args?: McpJsonObject;
    id?: number;
}) => McpJsonObject;
export { fixtureInit, fixtureDir, fixtureJson, fixtureHash, fixtureClient, fixtureNode, fixtureNodeOff, fixtureRes, fixtureConfig, fixtureSettings, fixtureTools, fixtureToolBody, fixtureFacilitator, fixtureOrigin, };
