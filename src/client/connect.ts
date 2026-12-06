import { createHash } from 'node:crypto';
import { arch, hostname, platform } from 'node:os';
import { createInterface } from 'node:readline';
import {
    McpBodyType,
    McpConnectOptions,
    McpDefaultTool,
    McpError,
    McpHeader,
    McpJson,
    McpJsonObject,
    McpManifestRoute,
    McpMethod,
    McpReplyBody,
    McpRoute,
    McpRpcCode,
    McpRpcRequest,
    McpRpcResponse,
    McpServiceManifest,
    McpSessionCreate,
    McpSessionPoll,
    McpSessionStatus,
} from '../types';
import {
    targetUrlOf,
    tokenForget,
    tokenHostOf,
    tokenRead,
    tokenWrite,
} from './store';

const
    /** Json rpc version */
    rpcVersion = `2.0`,
    /** Parse error code */
    rpcParseError = -32700,
    /** Manifest file extension */
    manifestExt = `.json`,
    /** Top-up poll delay (ms) */
    topUpPollMs = 3000,
    /** Manifest url for a target */
    manifestUrlOf = ({ target }: { target: string }): string => {
        const trimmed = target.trim().replace(/\/+$/, ``);
        if (trimmed.endsWith(manifestExt)) return trimmed;
        const url = targetUrlOf({ target: trimmed });
        return `${url}${McpRoute.serviceManifest}`;
    },
    /** Manifest url with override */
    manifestOf = ({ target }: { target: string }): string =>
        manifestUrlOf({ target }),
    /** Load a service manifest */
    manifestLoad = async ({ target }: { target: string }):
        Promise<McpServiceManifest> => {
        const
            url = manifestOf({ target }),
            res = await fetch(url);
        if (!res.ok) throw new Error(`manifest ${res.status} ${url}`);
        const manifest = await res.json() as McpServiceManifest;
        if (!manifest?.endpoint) throw new Error(`manifest missing endpoint`);
        return manifest;
    },
    /** Post one rpc message */
    rpcPost = async ({ manifest, message, token }: {
        manifest: McpServiceManifest,
        message: McpRpcRequest,
        token?: string,
    }): Promise<McpRpcResponse | undefined> => {
        const headers: Record<string, string> = {
            [McpHeader.contentType]: McpBodyType.json,
        };
        if (token) headers[McpHeader.authorization] = `Bearer ${token}`;

        try {
            const res = await fetch(manifest.endpoint, {
                method: `POST`,
                headers,
                body: JSON.stringify(message),
            });
            if (res.status == 402) return {
                jsonrpc: rpcVersion,
                id: message.id,
                error: {
                    code: McpRpcCode.outOfCredits,
                    message: `payment required`,
                    data: { e: McpError.noCredits, packs: 1 },
                },
            };
            if (!res.ok) {
                console.error(`upstream ${res.status} ${manifest.endpoint}`);
                return;
            };
            return JSON.parse(await res.text()) as McpRpcResponse;
        } catch (e) {
            console.error(`upstream unreachable`, e);
            return;
        };
    },
    /** Post one session body */
    jsonPost = async ({ url, body }: {
        url: string,
        body: McpJsonObject,
    }): Promise<McpSessionCreate | McpSessionPoll | McpReplyBody
        | undefined> => {
        try {
            const res = await fetch(url, {
                method: `POST`,
                headers: { [McpHeader.contentType]: McpBodyType.json },
                body: JSON.stringify(body),
            });
            if (!res.ok) return;
            return JSON.parse(await res.text()) as
                McpSessionCreate | McpSessionPoll | McpReplyBody;
        } catch (e) {
            console.error(`top-up request failed`, e);
            return;
        };
    },
    /** Poll until paid */
    topUpWait = ({ url, fingerprint, code }: {
        url: string,
        fingerprint: string,
        code: string,
    }): Promise<McpSessionPoll | undefined> => new Promise((resolve) => {
        /** Poll once */
        const tick = async (): Promise<void> => {
            const reply = await jsonPost({
                url,
                body: { fingerprint, c: code },
            });
            if (!reply) {
                console.error(`top-up poll failed`);
                resolve(undefined);
                return;
            };
            if (`e` in reply && reply.e == McpError.expired) {
                console.error(`top-up expired`);
                resolve(undefined);
                return;
            };
            if (!(`status` in reply)) {
                console.error(`top-up refused`);
                resolve(undefined);
                return;
            };
            if (reply.status == McpSessionStatus.paid) {
                resolve(reply);
                return;
            };
            // keep stdin closeable
            setTimeout(tick, topUpPollMs).unref();
        };
        tick();
    }),
    /** Open a top-up */
    topUp = async ({ manifest, host }: {
        manifest: McpServiceManifest,
        host: string,
    }): Promise<string | undefined> => {
        const
            fingerprint = createHash(`sha256`)
                .update(`${hostname()}|${platform()}|${arch()}`)
                .digest(`hex`),
            url = manifest.routes[McpManifestRoute.session],
            created = await jsonPost({ url, body: { fingerprint } });
        if (!created || !(`code` in created)) {
            console.error(`top-up unavailable`);
            return;
        };

        console.error(`Top-up code ${created.code}`);
        console.error(`Top-up invoice ${created.invoice}`);
        console.error(`Pay with lightning:${created.invoice}`);

        const paid = await topUpWait({
            url,
            fingerprint,
            code: created.code,
        });
        if (!paid) return;

        const token = `${paid.token || ``}`;
        if (!token.startsWith(`ds_`)) {
            console.error(`top-up token missing`);
            return;
        };

        tokenWrite({ host, token });
        console.error(`Top-up credits ${paid.credits || 0}`);
        return token;
    },
    /** Write one reply line */
    bridgeWrite = (reply: McpRpcResponse): void => {
        process.stdout.write(`${JSON.stringify(reply)}\n`);
    },
    /** Bridge stdin to gateway */
    bridge = async ({ target }: { target: string }): Promise<void> => {
        const
            manifest = await manifestLoad({ target }).catch((e) => {
                console.error(`connect failed`, e);
                return undefined;
            }),
            host = tokenHostOf({ target });
        if (!manifest) {
            process.exitCode = 1;
            return;
        };
        let token = tokenRead({ host })?.token;

        const
            first = await rpcPost({
                manifest,
                message: {
                    jsonrpc: rpcVersion,
                    id: 1,
                    method: McpMethod.toolsList,
                },
            }),
            tools = first?.result?.tools;
        if (!tools) {
            console.error(`tools/list failed`);
            process.exitCode = 1;
            return;
        };

        console.error(
            `Ready: ${manifest.service.title || manifest.service.name},`
            + ` ${tools.length} tools`,
        );

        const rl = createInterface({
            input: process.stdin,
            crlfDelay: Infinity,
        });
        for await (const line of rl) {
            const text = line.trim();
            if (!text) continue;

            let message: McpRpcRequest;
            try {
                message = JSON.parse(text) as McpRpcRequest;
            } catch {
                bridgeWrite({
                    jsonrpc: rpcVersion,
                    error: { code: rpcParseError, message: `invalid json` },
                });
                continue;
            };
            if (typeof message?.method != `string`) {
                bridgeWrite({
                    jsonrpc: rpcVersion,
                    error: { code: rpcParseError, message: `invalid json` },
                });
                continue;
            };
            if (message.id === undefined) continue;

            if (message.method == McpMethod.toolsList) {
                bridgeWrite({
                    jsonrpc: rpcVersion,
                    id: message.id,
                    result: { tools },
                });
                continue;
            };

            let reply = await rpcPost({ manifest, message, token });
            if (reply?.error?.data?.e == McpError.noCredits) {
                token = await topUp({ manifest, host }) || token;
                reply = await rpcPost({ manifest, message, token });
            };

            bridgeWrite(reply || {
                jsonrpc: rpcVersion,
                id: message.id,
                error: {
                    code: McpRpcCode.internalError,
                    message: `upstream unavailable`,
                },
            });
        };
    },
    /** Run one read-only command */
    oneShot = async ({ target, options }: {
        target: string,
        options: McpConnectOptions,
    }): Promise<void> => {
        const
            host = tokenHostOf({ target }),
            token = tokenRead({ host })?.token;

        if (options.forget) {
            tokenForget({ host });
            console.error(`Forgot ${host}`);
            return;
        };

        try {
            const manifest = await manifestLoad({ target });

            if (options.balance) {
                const reply = await rpcPost({
                    manifest,
                    token,
                    message: {
                        jsonrpc: rpcVersion,
                        id: 1,
                        method: McpMethod.toolsCall,
                        params: {
                            name: McpDefaultTool.balance,
                            arguments: {},
                        },
                    },
                });
                if (reply?.error) {
                    console.error(`balance failed`, reply.error.message);
                    process.exitCode = 1;
                    return;
                };
                const text = reply?.result?.content?.[0]?.text;
                if (!text) {
                    console.log(`{}`);
                    return;
                };
                console.log(JSON.stringify(
                    JSON.parse(text) as McpJson,
                    null,
                    2,
                ));
                return;
            };

            if (options.pricing) {
                const
                    pricingUrl = manifest.routes[McpManifestRoute.pricing],
                    pricing = await fetch(pricingUrl);
                if (!pricing.ok) {
                    console.error(`pricing ${pricing.status}`);
                    process.exitCode = 1;
                    return;
                };
                console.log(JSON.stringify(
                    await pricing.json() as McpJson,
                    null,
                    2,
                ));
                return;
            };

            if (options.tools) {
                const reply = await rpcPost({
                    manifest,
                    message: {
                        jsonrpc: rpcVersion,
                        id: 1,
                        method: McpMethod.toolsList,
                    },
                });
                if (!reply?.result) {
                    console.error(`tools/list failed`);
                    process.exitCode = 1;
                    return;
                };
                console.log(JSON.stringify(reply.result, null, 2));
            };
        } catch (e) {
            console.error(`request failed`, e);
            process.exitCode = 1;
        };
    },
    /** Run the agent cli */
    connectRun = async ({ options }: {
        options: McpConnectOptions,
    }): Promise<void> => {
        const target = options.manifestUrl || options.target;
        if (
            options.forget
            || options.balance
            || options.pricing
            || options.tools
        ) {
            await oneShot({ target, options });
            return;
        };
        await bridge({ target });
    };

export {
    connectRun,
    bridge,
    oneShot,
    topUp,
    rpcPost,
    manifestLoad,
    manifestOf,
    manifestUrlOf,
};
