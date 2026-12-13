import { McpConnectOptions, McpRpcRequest, McpRpcResponse, McpServiceManifest } from '../types';
declare const 
/** Manifest url for a target */
manifestUrlOf: ({ target }: {
    target: string;
}) => string, 
/** Manifest url with override */
manifestOf: ({ target }: {
    target: string;
}) => string, 
/** Load a service manifest */
manifestLoad: ({ target }: {
    target: string;
}) => Promise<McpServiceManifest>, 
/** Post one rpc message */
rpcPost: ({ manifest, message, token }: {
    manifest: McpServiceManifest;
    message: McpRpcRequest;
    token?: string;
}) => Promise<McpRpcResponse | undefined>, 
/** Open a top-up */
topUp: ({ manifest, host }: {
    manifest: McpServiceManifest;
    host: string;
}) => Promise<string | undefined>, 
/** Bridge stdin to gateway */
bridge: ({ target }: {
    target: string;
}) => Promise<void>, 
/** Run one read-only command */
oneShot: ({ target, options }: {
    target: string;
    options: McpConnectOptions;
}) => Promise<void>, 
/** Run the agent cli */
connectRun: ({ options }: {
    options: McpConnectOptions;
}) => Promise<void>;
export { connectRun, bridge, oneShot, topUp, rpcPost, manifestLoad, manifestOf, manifestUrlOf, };
