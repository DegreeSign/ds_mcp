import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { McpRpcRequest } from '../types';

const
    /** Bearer token */
    authBearer = ({ value }: { value?: string }): string | undefined => {
        if (typeof value != `string`) return;
        const parts = value.trim().split(/\s+/);
        if (parts.length != 2) return;
        if (parts[0]?.toLowerCase() != `bearer`) return;
        const token = `${parts[1] || ``}`.trim();
        return token.startsWith(`ds_`) ? token : undefined;
    },
    /** Body without its signature */
    authBody = ({ body }: { body: McpRpcRequest }): string => {
        const rest = { ...body };
        delete rest.signature;
        return JSON.stringify(rest);
    },
    /** Key hash */
    authHash = ({ value }: { value: string }): string =>
        createHash(`sha256`).update(value).digest(`hex`),
    /** Client hmac */
    authHmac = ({ secret, clientId }: {
        secret: string,
        clientId: string,
    }): string => createHmac(`sha256`, secret).update(clientId).digest(`hex`),
    /** Body signature */
    authSign = ({ hmac, body }: {
        hmac: string,
        body: McpRpcRequest,
    }): string => createHmac(`sha256`, hmac)
        .update(authBody({ body }))
        .digest(`hex`),
    /** Verify a signed body */
    authVerify = ({ secret, body, clientIdOfKey }: {
        secret: string,
        body: McpRpcRequest,
        clientIdOfKey: (key: string) => string | undefined,
    }): string | undefined => {
        if (typeof body.key != `string` || typeof body.signature != `string`)
            return;
        const
            clientId = clientIdOfKey(body.key),
            expected = clientId
                ? authSign({
                    hmac: authHmac({ secret, clientId }),
                    body,
                })
                : ``,
            given = Buffer.from(body.signature, `hex`),
            wanted = Buffer.from(expected, `hex`);
        if (!given.length || given.length != wanted.length) return;
        return timingSafeEqual(given, wanted) ? clientId : undefined;
    };

export {
    authBearer,
    authHash,
    authHmac,
    authSign,
    authVerify,
};
