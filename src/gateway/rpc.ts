import {
    McpBalanceData,
    McpCallInput,
    McpDefaultTool,
    McpError,
    McpJson,
    McpJsonObject,
    McpMethod,
    McpRefused,
    McpRoute,
    McpRpcCode,
    McpRpcDeps,
    McpRpcResponse,
    McpRpcResult,
    McpSchema,
    McpTopUp,
} from '../types';
import { McpToolError } from '../core/errors';
import { payQr } from '../payments/qr';
import { sessionOpen } from './session';

const
    /** Json rpc version */
    rpcVersion = `2.0`,
    /** Mcp protocol version */
    protocolVersion = `2025-06-18`,
    /** Fill schema defaults */
    applyDefaults = ({ schema, value }: {
        schema: McpSchema,
        value: McpJson,
    }): McpJson => {
        const items = schema.items;

        if (schema.type == `array` && Array.isArray(value) && items)
            return value.map(item => applyDefaults({
                schema: items,
                value: item,
            }));
        if (
            schema.type != `object`
            || !value
            || typeof value != `object`
            || Array.isArray(value)
        ) return value;

        const output: McpJsonObject = { ...value };

        for (const key in schema.properties) {
            const child = schema.properties[key];
            if (!child) continue;
            const current = output[key];
            if (typeof current == `undefined`) {
                if (typeof child.default != `undefined`)
                    output[key] = child.default;
                continue;
            };
            output[key] = applyDefaults({ schema: child, value: current });
        };

        return output;
    },
    /** Value fits a schema */
    schemaFits = ({ schema, value }: {
        schema: McpSchema,
        value: McpJson,
    }): boolean => {
        if (schema.enum && (
            typeof value != `string`
            || !schema.enum.includes(value)
        )) return false;

        switch (schema.type) {
            case `object`: {
                if (!value || typeof value != `object` || Array.isArray(value))
                    return false;
                for (const key of schema.required || [])
                    if (value[key] === undefined) return false;
                for (const key in value) {
                    const child = schema.properties?.[key];
                    if (!child) {
                        if (schema.additionalProperties === false) return false;
                        continue;
                    };
                    if (!schemaFits({ schema: child, value: value[key] }))
                        return false;
                };
                return true;
            };
            case `array`: {
                if (!Array.isArray(value)) return false;
                if (schema.minItems && value.length < schema.minItems)
                    return false;
                if (schema.maxItems && value.length > schema.maxItems)
                    return false;
                if (!schema.items) return true;
                for (const item of value)
                    if (!schemaFits({ schema: schema.items, value: item }))
                        return false;
                return true;
            };
            case `string`:
                return typeof value == `string`;
            case `integer`:
                if (typeof value != `number` || !Number.isInteger(value))
                    return false;
                break;
            case `number`:
                if (typeof value != `number` || !Number.isFinite(value))
                    return false;
                break;
            case `boolean`:
                return typeof value == `boolean`;
            default:
                return true;
        };

        if (schema.minimum !== undefined && (value as number) < schema.minimum)
            return false;
        if (schema.maximum !== undefined && (value as number) > schema.maximum)
            return false;
        return true;
    },
    /** Top-up offer for a refused paid call */
    topUpOf = async ({ deps, ips }: {
        deps: McpRpcDeps,
        ips: string,
    }): Promise<McpTopUp | undefined> => {
        const
            settings = deps.settings,
            lightning = settings.payment?.lightning,
            opened = sessionOpen({
                deps: {
                    settings,
                    ledger: deps.ledger,
                    stats: deps.stats,
                    node: deps.node,
                    rate: deps.rate,
                },
                ips,
            });
        if (`e` in opened) return;
        if (!opened.fingerprint || !lightning) return;
        return {
            sats: lightning.sats,
            credits: lightning.credits,
            invoice: opened.invoice,
            qr: await payQr({ invoice: opened.invoice }),
            code: opened.code,
            fingerprint: opened.fingerprint,
            expiresAt: opened.expiresAt,
            poll: `${settings.publicUrl}${McpRoute.session}`,
        };
    },
    /** Dispatch one json rpc message */
    rpcDispatch = async ({ input, deps }: {
        input: McpCallInput,
        deps: McpRpcDeps,
    }): Promise<McpRpcResponse | undefined> => {
        const
            message = input.message,
            id = message?.id,
            method = `${message?.method || ``}`,
            /** Success reply */
            pass = (result: McpRpcResult): McpRpcResponse => ({
                jsonrpc: rpcVersion,
                id,
                result,
            }),
            /** Failure reply */
            fail = (code: McpRpcCode, text: string, data?: McpRefused):
                McpRpcResponse => ({
                jsonrpc: rpcVersion,
                id,
                error: data
                    ? { code, message: text, data }
                    : { code, message: text },
            });

        if (typeof id == `undefined` || method == McpMethod.initialized)
            return;

        if (method == McpMethod.initialize)
            return pass({
                protocolVersion,
                capabilities: { tools: {} },
                serverInfo: {
                    name: deps.settings.service.name,
                    version: deps.settings.service.version || `0.0.0`,
                },
            });
        if (method == McpMethod.ping) return pass({});
        if (method == McpMethod.toolsList)
            return pass({ tools: deps.catalog.tools });
        if (method != McpMethod.toolsCall)
            return fail(
                McpRpcCode.methodNotFound,
                `unknown method ${method}`,
            );

        const
            params = message.params
                && typeof message.params == `object`
                && !Array.isArray(message.params)
                ? message.params
                : {},
            name = typeof params.name == `string` ? params.name : ``,
            tool = deps.catalog.tools.find(entry => entry.name == name),
            rawArgs = params.arguments;

        if (!tool)
            return fail(McpRpcCode.invalidParams, `unknown tool ${name}`);

        // free tools answer without a key
        if (name == McpDefaultTool.pricing) {
            deps.stats.recordFree({ tool: name });
            return pass({
                content: [{
                    type: `text`,
                    text: JSON.stringify(deps.pricing),
                }],
            });
        };

        if (name == McpDefaultTool.balance) {
            const balance: McpBalanceData = input.clientId
                ? deps.ledger.balance({ clientId: input.clientId })
                : {
                    authenticated: false,
                    balance: 0,
                    bought: 0,
                    spent: 0,
                    calls: 0,
                    tools: [],
                };
            deps.stats.recordFree({ tool: name });
            return pass({
                content: [{
                    type: `text`,
                    text: JSON.stringify(balance),
                }],
            });
        };

        const
            runner = deps.catalog.runners.get(name),
            paid = tool.requiresPayment,
            args = applyDefaults({
                schema: tool.inputSchema,
                value: rawArgs
                    && typeof rawArgs == `object`
                    && !Array.isArray(rawArgs)
                    ? rawArgs
                    : {},
            }) as McpJsonObject;

        if (!runner)
            return fail(McpRpcCode.invalidParams, `unknown tool ${name}`);
        if (paid && !input.clientId) {
            const payment = await topUpOf({ deps, ips: input.ips });
            return fail(McpRpcCode.invalidParams, `${name} needs an api key`, {
                e: McpError.unauthorized,
                packs: 1,
                ...(payment ? { payment } : {}),
            });
        };
        if (!schemaFits({ schema: tool.inputSchema, value: args }))
            return fail(
                McpRpcCode.invalidParams,
                `invalid arguments for ${name}`,
            );

        if (
            paid
            && input.clientId
            && !deps.ledger.charge({
                clientId: input.clientId,
                credits: tool.credits,
                tool: name,
            })
        ) {
            const payment = await topUpOf({ deps, ips: input.ips });
            return fail(
                McpRpcCode.outOfCredits,
                `no credits`,
                {
                    e: McpError.noCredits,
                    packs: 1,
                    ...(payment ? { payment } : {}),
                },
            );
        };

        const
            controller = new AbortController(),
            timeoutMs = deps.settings.tools.find(
                entry => entry.name == name,
            )?.timeoutMs || deps.settings.limits.toolTimeoutMs;

        let timedOut = false;

        const timer = setTimeout(() => {
            timedOut = true;
            controller.abort();
        }, timeoutMs);

        try {
            const output = await Promise.race([
                runner({
                    args,
                    ctx: {
                        clientId: input.clientId,
                        ips: input.ips,
                        signal: controller.signal,
                        tool: name,
                    },
                }),
                new Promise<never>((_, reject) => {
                    controller.signal.addEventListener(
                        `abort`,
                        () => reject(new Error(`tool timeout`)),
                    );
                }),
            ]);
            const text = JSON.stringify(output);
            if (!paid) deps.stats.recordFree({ tool: name });
            return pass({
                content: [{
                    type: `text`,
                    text,
                }],
                ...(paid ? { _meta: tool._meta } : {}),
            });
        } catch (e) {
            // expected refusals stay silent
            if (!(e instanceof McpToolError))
                console.log(`tool call failed`, name, e);
            if (!paid) deps.stats.recordFree({ tool: name });
            deps.stats.recordFailed({ tool: name });
            if (
                paid
                && input.clientId
                && deps.ledger.refund({
                    clientId: input.clientId,
                    credits: tool.credits,
                    tool: name,
                })
            ) deps.stats.recordRefund({ tool: name });
            if (e instanceof McpToolError) return fail(e.code, e.message);
            return fail(
                McpRpcCode.internalError,
                timedOut ? `tool timed out` : `tool failed`,
            );
        } finally {
            clearTimeout(timer);
        };
    };

export {
    applyDefaults,
    rpcDispatch,
    schemaFits,
};
