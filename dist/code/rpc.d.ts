import { McpCallInput, McpJson, McpRpcDeps, McpRpcResponse, McpSchema } from '../types';
declare const 
/** Fill schema defaults */
applyDefaults: ({ schema, value }: {
    schema: McpSchema;
    value: McpJson;
}) => McpJson, 
/** Value fits a schema */
schemaFits: ({ schema, value }: {
    schema: McpSchema;
    value: McpJson;
}) => boolean, 
/** Dispatch one json rpc message */
rpcDispatch: ({ input, deps }: {
    input: McpCallInput;
    deps: McpRpcDeps;
}) => Promise<McpRpcResponse | undefined>;
export { applyDefaults, rpcDispatch, schemaFits, };
