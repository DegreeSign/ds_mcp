import {
    McpChain,
    McpClientSnippets,
    McpManifestRoute,
    McpManifestTool,
    McpRoute,
    McpServiceManifest,
    McpSettings,
    McpToolDescriptor,
} from '../types';
import { catalogPricing, paymentCardOf } from '../catalog/catalog';

const
    /** Url host part */
    hostOf = ({ url }: { url: string }): string => {
        const host = /^[a-z]+:\/\/([^/:?#]+)/i.exec(url)?.[1];
        return `${host || url}`.replace(/\/+$/, ``);
    },
    /** Build the service manifest */
    manifestBuild = ({ settings, tools }: {
        settings: McpSettings,
        tools: McpToolDescriptor[],
    }): McpServiceManifest => {
        const
            paid = tools.some(tool => tool.credits > 0),
            rows: McpManifestTool[] = [],
            // whole route map required
            routeMap = {
                [McpManifestRoute.mcp]:
                    `${settings.publicUrl}${McpRoute.mcp}`,
                [McpManifestRoute.account]:
                    `${settings.publicUrl}${McpRoute.account}`,
                [McpManifestRoute.pricing]:
                    `${settings.publicUrl}${McpRoute.pricing}`,
                ...(paid ? {
                    [McpManifestRoute.paymentManifest]:
                        `${settings.publicUrl}${McpRoute.manifest}`,
                    [McpManifestRoute.pack]:
                        `${settings.publicUrl}${McpRoute.pack}`,
                    [McpManifestRoute.session]:
                        `${settings.publicUrl}${McpRoute.session}`,
                } : {}),
            } as McpServiceManifest[`routes`];

        for (const tool of tools)
            rows.push({
                name: tool.name,
                description: tool.description,
                credits: tool.credits,
                inputSchema: tool.inputSchema,
                path: tool.path,
                method: tool.method,
                requiresPayment: tool.requiresPayment,
                _meta: tool._meta
                    ? {
                        price: { credits: tool._meta.price.credits },
                        requiresPayment: tool._meta.requiresPayment,
                    }
                    : undefined,
            });

        return {
            schemaVersion: 1,
            service: settings.service,
            endpoint: `${settings.publicUrl}${McpRoute.mcp}`,
            routes: routeMap,
            install: settings.install,
            payment: paymentCardOf({ settings }),
            tools: rows,
            pricing: catalogPricing({ settings }),
        };
    },
    /** Llms txt section */
    llmsSection = ({ manifest }: { manifest: McpServiceManifest }): string => {
        const
            service = manifest.service,
            payment = manifest.payment,
            routes = manifest.routes,
            paid = manifest.tools.some(tool => tool.credits > 0),
            host = hostOf({ url: manifest.endpoint }),
            connector = `npx -y @degreesign/mcp ${host}`,
            site = manifest.endpoint.endsWith(McpRoute.mcp)
                ? manifest.endpoint.slice(0, -McpRoute.mcp.length)
                : manifest.endpoint,
            lines: string[] = [
                `## MCP Server`,
                ``,
                `Endpoint (POST only): ${manifest.endpoint}`,
                `Docs: ${service.docs || site}`,
                ...(paid ? [`Credits: ${routes[McpManifestRoute.pack]}`] : []),
                `Pricing: ${routes[McpManifestRoute.pricing]}`,
                ...(paid
                    ? [`Manifest: ${routes[McpManifestRoute.paymentManifest]}`]
                    : []),
                ``,
                `Transport: connect over streamable http with \`${connector}\`.`,
                ...(payment?.length
                    ? payment.map(row =>
                        `${row.credits} credits for ${row.amount} ${
                            row.chain == McpChain.lightning
                                ? `sats`
                                : row.coin
                        }`
                    )
                    : []),
                ``,
            ];

        for (const tool of manifest.tools)
            lines.push(`- ${tool.name}: ${tool.credits > 0
                ? `${tool.credits} credit${tool.credits == 1 ? `` : `s`}`
                : `free`}`);

        return lines.join(`\n`);
    },
    /** Client setup snippets */
    clientSnippets = ({ manifest }: { manifest: McpServiceManifest }):
        McpClientSnippets => {
        const
            key = manifest.service.name,
            host = hostOf({ url: manifest.endpoint }),
            desktop = JSON.stringify({
                mcpServers: {
                    [key]: {
                        command: `npx`,
                        args: [`-y`, `@degreesign/mcp`, host],
                    },
                },
            }, undefined, 2),
            cursor = JSON.stringify({
                mcpServers: {
                    [key]: { url: manifest.endpoint },
                },
            }, undefined, 2),
            http = [
                `curl -X POST ${manifest.endpoint}`,
                `  -H "content-type: application/json"`,
                `  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`,
            ].join(` \\\n`);

        return { desktop, cursor, http };
    };

export {
    clientSnippets,
    llmsSection,
    manifestBuild,
};
