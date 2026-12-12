import {
    McpCatalog,
    McpChain,
    McpCoin,
    McpDefaultTool,
    McpHttpMethod,
    McpPricingData,
    McpPricingRow,
    McpPricingTool,
    McpRoute,
    McpSettings,
    McpTool,
    McpToolDescriptor,
    McpToolRunFn,
} from '../types';
import { toolRunner } from './resolve';
import { schemaEmpty } from '../core/schema';

const
    /** Descriptor for one tool */
    descriptorOf = (tool: McpTool): McpToolDescriptor => {
        const
            credits = tool.credits,
            requiresPayment = credits > 0;
        return {
            name: tool.name,
            description: requiresPayment
                ? `${tool.description} Costs ${credits} credits.`
                : tool.description,
            inputSchema: tool.inputSchema || schemaEmpty,
            credits,
            requiresPayment,
            path: `path` in tool ? tool.path : undefined,
            method: `method` in tool
                ? tool.method || McpHttpMethod.post
                : undefined,
            _meta: requiresPayment
                ? {
                    price: { credits },
                    requiresPayment,
                }
                : undefined,
        };
    },
    /** Default free tools */
    defaultToolDescriptors: McpToolDescriptor[] = [{
        name: McpDefaultTool.pricing,
        description: `Payment rails, amounts and credits, plus every tool price.`,
        inputSchema: schemaEmpty,
        credits: 0,
        requiresPayment: false,
    }, {
        name: McpDefaultTool.balance,
        description: `Balance, spend and per tool usage for the calling key.`,
        inputSchema: schemaEmpty,
        credits: 0,
        requiresPayment: false,
    }],
    /** Build the tool catalog */
    catalogBuild = ({ settings }: { settings: McpSettings }): McpCatalog => {
        const
            tools: McpToolDescriptor[] = [],
            runners = new Map<string, McpToolRunFn>();

        for (const tool of settings.tools) {
            tools.push(descriptorOf(tool));
            runners.set(tool.name, toolRunner({
                tool,
                resolve: settings.resolve,
                origin: settings.origin,
            }));
        };
        // copy shared rows
        for (const tool of defaultToolDescriptors) tools.push({ ...tool });

        return { tools, runners };
    },
    /** Public payment rows */
    paymentCardOf = ({ settings }: {
        settings: McpSettings,
    }): McpPricingRow[] => {
        const
            lightning = settings.payment?.lightning,
            rows: McpPricingRow[] = [];
        if (lightning) rows.push({
            coin: McpCoin.sats,
            chain: McpChain.lightning,
            amount: lightning.sats,
            credits: lightning.credits,
        });
        for (const row of settings.payment?.evm?.rows || [])
            rows.push({
                coin: row.coin,
                chain: row.chain,
                amount: row.amount,
                credits: row.credits,
            });
        return rows;
    },
    /** Price card */
    catalogPricing = ({ settings }: { settings: McpSettings }):
        McpPricingData => {
        const tools: McpPricingTool[] = [];

        for (const tool of settings.tools)
            tools.push({ name: tool.name, credits: tool.credits });
        for (const tool of defaultToolDescriptors)
            tools.push({ name: tool.name, credits: 0 });

        return {
            service: settings.service.name,
            payment: paymentCardOf({ settings }),
            tools,
            endpoint: `${settings.publicUrl}${McpRoute.mcp}`,
            docs: settings.service.docs || settings.publicUrl,
        };
    };

export {
    catalogBuild,
    catalogPricing,
    paymentCardOf,
    defaultToolDescriptors,
};
