import { McpRpcCode } from '../types';

/** Tool validation failure */
class McpToolError extends Error {
    /** Rpc error code */
    code: McpRpcCode;

    constructor({ message, code }: {
        message: string,
        code?: McpRpcCode,
    }) {
        super(message);
        this.name = `McpToolError`;
        this.code = code ?? McpRpcCode.invalidParams;
    }
}

export {
    McpToolError,
};