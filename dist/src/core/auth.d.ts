import { McpRpcRequest } from '../types';
declare const 
/** Bearer token */
authBearer: ({ value }: {
    value?: string;
}) => string | undefined, 
/** Key hash */
authHash: ({ value }: {
    value: string;
}) => string, 
/** Client hmac */
authHmac: ({ secret, clientId }: {
    secret: string;
    clientId: string;
}) => string, 
/** Body signature */
authSign: ({ hmac, body }: {
    hmac: string;
    body: McpRpcRequest;
}) => string, 
/** Verify a signed body */
authVerify: ({ secret, body, clientIdOfKey }: {
    secret: string;
    body: McpRpcRequest;
    clientIdOfKey: (key: string) => string | undefined;
}) => string | undefined;
export { authBearer, authHash, authHmac, authSign, authVerify, };
