import { createServer } from 'node:net';
import type { ServerResponse } from 'node:http';
import { join } from 'node:path';
import {
    APIData,
    ff,
    getServerConfig,
    ListenerSpecs,
    setServerConfig,
    startListener,
} from '@degreesign/server';
import { ln402Macaroon, ln402Replay } from '@coinexams/lightning';
import { oneMin } from '@degreesign/utils';
import {
    McpBodyType,
    McpError,
    McpFile,
    McpHeader,
    McpManifestRoute,
    McpRateTag,
    McpRpcCode,
    McpRpcRequest,
    McpRoute,
    McpServerConfig,
    McpServerHandle,
    McpServiceManifest,
    McpSettings,
    McpData,
} from '../types';
import { authBearer, authVerify } from '../core/auth';
import { catalogBuild, catalogPricing } from '../catalog/catalog';
import { configResolve } from '../catalog/config';
import { EvmSettler } from '../payments/evm';
import { Ledger } from '../state/ledger';
import { LightningNode } from '../payments/lightning';
import { manifestBuild } from '../publish/manifest';
import { ManifestSource } from '../payments/x402';
import { packProcess } from '../payments/pack';
import { RateLimiter } from '../core/rate';
import { rpcDispatch } from './rpc';
import { secretsLoad } from '../core/secrets';
import { sessionProcess } from './session';
import { Stats, statsRead } from '../state/stats';
import { withdrawRun } from '../payments/withdraw';

const
    /** Replay store lifetime (s) */
    replayTtl = 7200,
    /** Sdk body limit (mb) */
    sdkBodyLimitMb = 1,
    /** Listener route name */
    routeOf = (route: string): string => route.replace(/^\/+/, ``),
    /** Json reply */
    replyJson = ({ res, data, status }: {
        res: ServerResponse,
        data: object,
        status: number,
    }) => {
        res.writeHead(status, { [McpHeader.contentType]: McpBodyType.json });
        res.end(JSON.stringify(data));
    },
    /** Start the mcp gateway */
    startMcpServer = (config: McpServerConfig): McpServerHandle => {
        let closed = false;

        const
            settings: McpSettings = configResolve({ config }),
            secrets = secretsLoad({ storageDir: settings.storageDir }),
            ledger = new Ledger({
                storageDir: settings.storageDir,
                hmacSecret: secrets.hmacSecret,
            }),
            counters = new Stats({ storageDir: settings.storageDir }),
            catalog = catalogBuild({ settings }),
            pricing = catalogPricing({ settings }),
            node = new LightningNode({
                retryMs: settings.limits.lightningRetryMs,
            }),
            rate = new RateLimiter(),
            store = ln402Replay({
                file: join(settings.storageDir, McpFile.replay),
                ttl: replayTtl,
            }),
            macaroon = ln402Macaroon({ rootKey: secrets.macaroonRootKey }),
            evm = settings.payment?.evm
                ? new EvmSettler({ settings, store })
                : undefined,
            manifest = new ManifestSource({
                deps: { settings, pricing, node, evm },
            }),
            paid = settings.tools.some(tool => tool.credits > 0),
            /** Service manifest */
            serviceManifest: McpServiceManifest = manifestBuild({
                settings,
                tools: catalog.tools,
            }),
            /** Listener route path */
            routePathOf = ({ route }: { route: McpManifestRoute }): string =>
                routeOf(serviceManifest.routes[route]
                    .slice(settings.publicUrl.length)),
            rpcRoutes: string[] = [McpRoute.mcp, ...(settings.aliases || [])]
                .map(route => routeOf(route)),
            /** Run one json rpc message */
            mcpCall = async ({ p }: { p: McpData }) => {
                const
                    message = p.body as unknown as McpRpcRequest,
                    bearer = authBearer({
                        value: p.req.headers.authorization,
                    }),
                    hasKey = message.key !== undefined;
                let clientId: string | undefined;

                if (bearer) clientId = ledger.clientIdOfKey({ key: bearer });
                else if (hasKey) {
                    clientId = authVerify({
                        secret: secrets.hmacSecret,
                        body: message,
                        clientIdOfKey: (key) =>
                            ledger.clientIdOfKey({ key }),
                    });
                };
                if ((bearer || hasKey) && !clientId) {
                    replyJson({
                        res: p.res,
                        status: 200,
                        data: {
                            jsonrpc: `2.0`,
                            id: message.id,
                            error: {
                                code: McpRpcCode.invalidParams,
                                message: `invalid credentials`,
                            },
                        },
                    });
                    return;
                };

                try {
                    const rpc = await rpcDispatch({
                        input: {
                            message,
                            clientId,
                            ips: p.ips,
                        },
                        deps: {
                            settings,
                            catalog,
                            pricing,
                            ledger,
                            stats: counters,
                            node,
                            rate,
                        },
                    });
                    if (!rpc) {
                        p.res.writeHead(202);
                        p.res.end();
                        return;
                    };
                    replyJson({ res: p.res, status: 200, data: rpc });
                } catch (e) {
                    console.log(`mcp call failed`, e);
                    ff(p.res);
                };
            },
            /** Route listeners */
            listeners: ListenerSpecs<McpData>[] = [{
                endPoint: routePathOf({ route: McpManifestRoute.pricing }),
                method: `GET`,
                task: `MCP price card`,
                fun: ({ res }: McpData) =>
                    replyJson({ res, status: 200, data: pricing }),
            }, {
                endPoint: routeOf(McpRoute.health),
                method: `GET`,
                task: `MCP health`,
                fun: ({ res }: McpData) => replyJson({
                    res,
                    status: 200,
                    data: {
                        service: settings.service.name,
                        ok: true,
                    },
                }),
            }, {
                endPoint: routePathOf({ route: McpManifestRoute.me }),
                method: `GET`,
                task: `MCP account`,
                fun: ({ req, res }: McpData) => {
                    const
                        bearer = authBearer({
                            value: req.headers.authorization,
                        }),
                        clientId = bearer
                            ? ledger.clientIdOfKey({ key: bearer })
                            : undefined;
                    if (!clientId) {
                        replyJson({
                            res,
                            status: 401,
                            data: { e: McpError.unauthorized },
                        });
                        return;
                    };
                    replyJson({
                        res,
                        status: 200,
                        data: ledger.balance({ clientId }),
                    });
                },
            }, {
                endPoint: routeOf(McpRoute.serviceManifest),
                method: `GET`,
                task: `MCP service manifest`,
                fun: ({ res }: McpData) =>
                    replyJson({ res, status: 200, data: serviceManifest }),
            }];

        for (const route of rpcRoutes)
            listeners.push({
                endPoint: route,
                task: `MCP tool call`,
                fun: (p: McpData) => mcpCall({ p }),
            });

        if (paid)
            listeners.push({
                endPoint: routePathOf({ route: McpManifestRoute.pack }),
                task: `MCP credit pack`,
                fun: (p: McpData) => packProcess({
                    deps: {
                        settings,
                        pricing,
                        ledger,
                        stats: counters,
                        node,
                        evm,
                        store,
                        macaroon,
                        rate,
                    },
                    req: p.req,
                    res: p.res,
                    ips: p.ips,
                }),
            }, {
                endPoint: routePathOf({ route: McpManifestRoute.session }),
                task: `MCP credit session`,
                fun: (p: McpData) => sessionProcess({
                    deps: {
                        settings,
                        ledger,
                        stats: counters,
                        node,
                        rate,
                    },
                    req: p.req,
                    res: p.res,
                    ips: p.ips,
                }),
            }, {
                endPoint: routePathOf({
                    route: McpManifestRoute.paymentManifest,
                }),
                method: `GET`,
                task: `MCP payment manifest`,
                fun: async ({ res }: McpData) => {
                    try {
                        const data = await manifest.read();
                        if (!data) {
                            replyJson({
                                res,
                                status: 503,
                                data: { e: McpError.unavailable },
                            });
                            return;
                        };
                        replyJson({ res, status: 200, data });
                    } catch (e) {
                        console.log(`manifest reply failed`, e);
                        ff(res);
                    };
                },
            });

        const
            /** Host body cap */
            hostBodyLimitMb = getServerConfig().maxBodySizeMB;

        // keep the sdk body cap tight
        setServerConfig({ maxBodySizeMB: sdkBodyLimitMb });

        /** Gate every request */
        const listen = ({ endPoint, ips, req, res, fun }: APIData<McpData>) => {
            if (closed) {
                ff(res);
                return;
            };
            if (config.guard && !config.guard({ ips, req, endPoint })) {
                ff(res);
                return;
            };

            const isRpc = rpcRoutes.includes(endPoint);
            if (!isRpc && req.method == `POST`) {
                const body = req.body;
                if (
                    typeof body != `object`
                    || !body
                    || Array.isArray(body)
                    || JSON.stringify(body).length > settings.limits.maxBody
                ) {
                    ff(res);
                    return;
                };
            };

            if (isRpc) {
                const
                    body = req.body,
                    message = body as unknown as McpRpcRequest;
                if (
                    typeof body != `object`
                    || !body
                    || Array.isArray(body)
                    || JSON.stringify(body).length > settings.limits.maxBody
                    || !message.jsonrpc
                    || typeof message.method != `string`
                    || !message.method
                ) {
                    ff(res);
                    return;
                };
                if (!rate.allow({
                    key: `${McpRateTag.call}:${ips}`,
                    max: settings.limits.callPerMinute,
                    windowMs: oneMin,
                })) {
                    replyJson({
                        res,
                        status: 429,
                        data: { e: McpError.rateLimited },
                    });
                    return;
                };
            };

            fun({ ips, req, res, body: req.body || {} });
        };

        const free = settings.port <= 0
            ? Promise.resolve(true)
            : new Promise<boolean>((resolve) => {
                const probe = createServer();
                probe.once(`error`, () => resolve(false));
                probe.once(`listening`, () => probe.close(() => resolve(true)));
                probe.listen(settings.port);
            });

        free.then((freePort) => {
            if (freePort) {
                startListener<McpData>({
                    port: settings.port,
                    allowedOrigins: settings.allowedOrigins,
                    listenProcessor: listen,
                    listeners,
                });
            } else
                console.log(`mcp port ${settings.port} busy, listener skipped`);

            // restore host body cap
            setServerConfig({ maxBodySizeMB: hostBodyLimitMb });
        }).catch((e) => console.log(`mcp listener failed`, e));

        return {
            port: settings.port,
            stats: () => statsRead({
                settings,
                catalog,
                ledger,
                stats: counters,
                node: paid ? node : undefined,
            }),
            withdrawSats: (input) => withdrawRun({
                input,
                deps: {
                    storageDir: settings.storageDir,
                    maxTimeSeconds: settings.limits.withdrawMaxTimeSeconds,
                    stats: counters,
                    node,
                },
            }),
            manifest: serviceManifest,
            pricing,
            ready: free.then(() => undefined),
            /** Refuse calls, keep port */
            close: () => {
                closed = true;
                counters.stop();
                return Promise.resolve();
            },
        };
    };

export {
    startMcpServer,
};
