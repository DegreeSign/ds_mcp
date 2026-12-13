import { McpRpcCode } from '../types';
/** Tool validation failure */
declare class McpToolError extends Error {
    /** Rpc error code */
    code: McpRpcCode;
    constructor({ message, code }: {
        message: string;
        code?: McpRpcCode;
    });
}
export { McpToolError, };
