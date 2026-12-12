import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { catalogBuild, catalogPricing } from '../catalog/catalog';
import { configResolve } from '../catalog/config';
import {
    clientSnippets,
    llmsSection,
    manifestBuild,
    registryBuild,
} from './manifest';
import { McpChain, McpCoin, McpRoute } from '../types';
import type {
    McpAsset,
    McpServerConfig,
    McpServerHandle,
    McpSite,
    McpSiteConfig,
} from '../types';

const
    /** Registry asset name */
    registryFile = `server.json`,
    /** Manifest asset path */
    manifestFile = McpRoute.serviceManifest.replace(/^\/+/, ``),
    /** Indented json text */
    jsonText = (value: object): string =>
        `${JSON.stringify(value, undefined, 2)}\n`,
    /** Assemble one site */
    createMcp = (config: McpSiteConfig): McpSite => {
        const
            settings = configResolve({ config }),
            catalog = catalogBuild({ settings }),
            pricing = catalogPricing({ settings }),
            manifest = manifestBuild({ settings, tools: catalog.tools }),
            serverConfig: McpServerConfig = {
                ...settings,
                payment: settings.payment
                    ? [
                        ...(settings.payment.lightning
                            ? [{
                                coin: McpCoin.sats,
                                chain: McpChain.lightning,
                                amount: settings.payment.lightning.sats,
                                credits: settings.payment.lightning.credits,
                            }]
                            : []),
                        ...(settings.payment.evm?.rows || [])
                            .map(row => ({
                                coin: row.coin,
                                chain: row.chain,
                                amount: row.amount,
                                credits: row.credits,
                                payTo: row.payTo,
                            })),
                    ]
                    : undefined,
                facilitator: settings.payment?.evm?.facilitator,
                facilitatorTimeoutMs:
                    settings.payment?.evm?.facilitatorTimeoutMs,
                guard: config.guard,
            },
            assets = (): McpAsset[] => [
                {
                    path: manifestFile,
                    content: jsonText(manifest),
                },
                {
                    path: registryFile,
                    content: jsonText(registryBuild({
                        manifest,
                        domain: config.domain,
                    })),
                },
            ];

        let
            handle: McpServerHandle | undefined,
            started: Promise<McpServerHandle> | undefined;

        return {
            config: serverConfig,
            manifest,
            pricing,
            tools: catalog.tools,
            routes: manifest.routes,
            start: (input) => {
                if (!started) started = (async () => {
                    const { startMcpServer } =
                        require(`../gateway/server`) as typeof import('../gateway/server');
                    const serverHandle = startMcpServer({
                        ...serverConfig,
                        resolve: input?.resolve || serverConfig.resolve,
                        guard: input?.guard || serverConfig.guard,
                    });
                    handle = serverHandle;
                    return serverHandle;
                })();
                return started;
            },
            stats: () => handle?.stats() || {
                service: settings.service,
                publicUrl: settings.publicUrl,
                tools: { total: 0, free: 0, paid: 0 },
                calls: {
                    total: 0,
                    free: 0,
                    paid: 0,
                    failed: 0,
                    refunded: 0,
                },
                credits: { sold: 0, spent: 0, balance: 0 },
                users: { count: 0, rows: [] },
                toolsUsage: [],
                withdrawals: { count: 0, totalSat: 0 },
                since: new Date().toISOString(),
                updated: new Date().toISOString(),
            },
            assets,
            writeAssets: ({ outDir }) => {
                for (const asset of assets()) {
                    const target = join(outDir, asset.path);
                    mkdirSync(dirname(target), { recursive: true });
                    writeFileSync(target, asset.content);
                };
            },
            llmsSection: () => llmsSection({ manifest }),
            clientSnippets: () => clientSnippets({ manifest }),
        };
    };

export {
    createMcp,
};