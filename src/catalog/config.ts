import {
    McpChain,
    McpChainRow,
    McpCoin,
    McpDefaultTool,
    McpEvmRow,
    McpFacilitatorConfig,
    McpFacilitatorSettings,
    McpHttpMethod,
    McpRelayerConfig,
    McpInstall,
    McpLightningPack,
    McpLimits,
    McpNetwork,
    McpPaymentRow,
    McpPaymentSettings,
    McpRoute,
    McpServerConfig,
    McpSettings,
    McpSiteConfig,
    McpTool,
} from '../types';

const
    /** Tool name shape */
    toolNamePattern = /^[a-z][a-z0-9_]{1,47}$/,
    /** Payout address shape */
    payToPattern = /^0x[0-9a-fA-F]{40}$/,
    /** Relayer key shape */
    relayerKeyPattern = /^0x[0-9a-fA-F]{64}$/,
    /** Absolute url shape */
    urlPattern = /^https?:\/\/\S+$/i,
    /** Default limits */
    defaultLimits: McpLimits = {
        maxBody: 64 * 1024,
        callPerMinute: 120,
        packPerHour: 20,
        sessionPerTenMinutes: 5,
        sessionMinutes: 30,
        sessionMax: 200,
        toolTimeoutMs: 30000,
        lightningRetryMs: 60000,
        withdrawMaxTimeSeconds: 60,
    },
    /** Default facilitator timeout */
    defaultFacilitatorTimeoutMs = 15000,
    /** Settlement service domain */
    degreesignDomain = `degreesign.com`,
    /** Managed relayer url */
    mcpRelayerUrl = `https://srv.${degreesignDomain}/mcp/settle`,
    /** Settlement contracts by network */
    mcpSettlementContracts: Partial<Record<McpNetwork, string>> = {
        [`eip155:1`]: ``,
        [`eip155:8453`]: ``,
        [`eip155:137`]: ``,
        [`eip155:42161`]: ``,
    },
    /** Default facilitator config */
    defaultFacilitator: McpFacilitatorConfig = {
        relayer: {
            url: mcpRelayerUrl,
            contract: mcpSettlementContracts,
        },
    },
    /** Mainnet settlement rows */
    chainRows: McpChainRow[] = [
        {
            coin: McpCoin.usdc,
            chain: McpChain.ethereum,
            network: `eip155:1`,
            asset: `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48`,
            name: `USD Coin`,
            version: `2`,
            decimals: 6,
        },
        {
            coin: McpCoin.usdc,
            chain: McpChain.base,
            network: `eip155:8453`,
            asset: `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`,
            name: `USD Coin`,
            version: `2`,
            decimals: 6,
        },
        {
            coin: McpCoin.usdc,
            chain: McpChain.polygon,
            network: `eip155:137`,
            asset: `0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359`,
            name: `USD Coin`,
            version: `2`,
            decimals: 6,
        },
        {
            coin: McpCoin.usdc,
            chain: McpChain.arbitrum,
            network: `eip155:42161`,
            asset: `0xaf88d065e77c8cC2239327C5EDb3A432268e5831`,
            name: `USD Coin`,
            version: `2`,
            decimals: 6,
        },
    ],
    /** Positive integer check */
    positiveInt = (value: number): boolean =>
        Number.isInteger(value) && value > 0,
    /** Optional limit override */
    limitOf = ({ value, fallback }: {
        value?: number,
        fallback: number,
    }): number => typeof value == `number` && value > 0 ? value : fallback,
    /** Resolved mount path */
    basePathResolve = ({ basePath }: { basePath?: string }): string => {
        const
            raw = `${basePath || McpRoute.mcp}`.trim(),
            prefixed = raw.startsWith(`/`) ? raw : `/${raw}`,
            resolved = prefixed.replace(/\/+$/, ``);
        if (!resolved) throw new Error(`basePath must be a path`);
        return resolved;
    },
    /** Resolved tool list */
    toolsResolve = ({ tools, basePath }: {
        tools: McpTool[],
        basePath: string,
    }): McpTool[] => {
        if (!Array.isArray(tools) || !tools.length)
            throw new Error(`tools must list at least one tool`);

        const
            names = new Set<string>(),
            resolved: McpTool[] = [];
        for (const tool of tools) {
            const name = `${tool?.name || ``}`;
            if (!toolNamePattern.test(name))
                throw new Error(`tool name ${name} is invalid`);
            if (names.has(name))
                throw new Error(`tool name ${name} is duplicated`);
            if (
                name == McpDefaultTool.pricing
                || name == McpDefaultTool.balance
            )
                throw new Error(`tool name ${name} is reserved`);
            if (
                typeof tool.credits != `number`
                || !Number.isInteger(tool.credits)
                || tool.credits < 0
            ) throw new Error(`tool ${name} needs whole credits`);

            const
                handler = `run` in tool && typeof tool.run == `function`,
                declared = `path` in tool && typeof tool.path == `string`
                    ? tool.path.trim()
                    : ``,
                path = declared || (handler ? `` : `${basePath}/${name}`);
            if (handler && declared)
                throw new Error(`tool ${name} has two handler sources`);
            if (path && !path.startsWith(`/`))
                throw new Error(`tool ${name} path must start with /`);
            if (`method` in tool && tool.method != undefined
                && tool.method != McpHttpMethod.get
                && tool.method != McpHttpMethod.post)
                throw new Error(`tool ${name} method is invalid`);
            names.add(name);
            resolved.push(handler ? tool : { ...tool, path });
        };
        return resolved;
    },
    /** Resolved data route origin */
    originResolve = ({ config, declarative }: {
        config: McpServerConfig,
        declarative: boolean,
    }): string | undefined => {
        const origin = `${config.origin || config.publicUrl || ``}`
            .trim().replace(/\/+$/, ``);
        // declarative needs an origin
        if (declarative && !config.resolve && !origin)
            throw new Error(`origin is required for declarative tools`);
        if (origin && !urlPattern.test(origin))
            throw new Error(`origin must be an http url`);
        return origin || undefined;
    },
    /** Resolved install hints */
    installResolve = ({ install }: { install?: McpInstall }):
        McpInstall | undefined => {
        if (!install) return;
        const
            prefix = `${install.prefix || ``}`.trim(),
            topUp = `${install.topUp || ``}`.trim();
        if (!prefix) throw new Error(`install prefix is required`);
        if (!urlPattern.test(topUp))
            throw new Error(`install topUp must be an http url`);
        return { prefix, topUp };
    },
    /** Resolved facilitator settings */
    facilitatorResolve = ({ facilitator, rows }: {
        facilitator?: McpFacilitatorConfig,
        rows: McpEvmRow[],
    }): McpFacilitatorSettings => {
        if (
            !facilitator
            || typeof facilitator != `object`
            || Array.isArray(facilitator)
        ) throw new Error(`facilitator config is required for evm rails`);
        const rpc: Partial<Record<McpNetwork, string[]>> = {};
        for (const row of rows) {
            if (rpc[row.network]) continue;
            const value = facilitator.rpc?.[row.network];
            const urls = (
                Array.isArray(value)
                    ? value
                    : typeof value == `string`
                        ? [value]
                        : []
            )
                .map(url => `${url || ``}`.trim())
                .filter(url => !!url);
            if (!urls.length) {
                if (!facilitator.relayer)
                    throw new Error(
                        `facilitator rpc is required for ${row.network}`
                    );
                continue;
            };
            for (const url of urls)
                if (!urlPattern.test(url))
                    throw new Error(`facilitator rpc must be an http url`);
            rpc[row.network] = urls;
        };
        const
            relayerKey = typeof facilitator.relayerKey == `string`
                ? facilitator.relayerKey.trim()
                : ``;
        if (relayerKey && !relayerKeyPattern.test(relayerKey))
            throw new Error(`facilitator relayerKey must be a private key`);
        let relayer: McpRelayerConfig | undefined;
        if (facilitator.relayer) {
            if (relayerKey)
                throw new Error(
                    `facilitator cannot set both relayer and relayerKey`
                );
            const
                raw = facilitator.relayer,
                url = `${raw.url || ``}`.trim();
            if (!urlPattern.test(url))
                throw new Error(`facilitator relayer url must be an http url`);
            const contract: Partial<Record<McpNetwork, string>> = {};
            for (const row of rows) {
                if (contract[row.network]) continue;
                const address = `${
                    raw.contract?.[row.network]
                    || mcpSettlementContracts[row.network]
                    || ``
                }`.trim();
                if (!payToPattern.test(address))
                    throw new Error(
                        `facilitator relayer contract is required for ${row.network}`
                    );
                contract[row.network] = address;
            };
            const apiKey = typeof raw.apiKey == `string`
                ? raw.apiKey.trim()
                : ``;
            relayer = {
                url,
                ...(apiKey ? { apiKey } : {}),
                contract,
            };
        };
        return {
            rpc,
            ...(relayerKey ? { relayerKey } : {}),
            ...(relayer ? { relayer } : {}),
            timeoutMs: limitOf({
                value: facilitator.timeoutMs,
                fallback: defaultFacilitatorTimeoutMs,
            }),
        };
    },
    /** Resolved payment settings */
    paymentResolve = ({ payment, facilitator }: {
        payment?: McpPaymentRow[],
        facilitator?: McpFacilitatorConfig,
    }): McpPaymentSettings | undefined => {
        if (!payment) return;
        if (!Array.isArray(payment) || !payment.length)
            throw new Error(`payment must list at least one rail`);

        const
            /** Accepted rail keys */
            seen = new Set<string>(),
            /** Evm rows */
            rows: McpEvmRow[] = [],
            /** Evm errors */
            evmErrors: Error[] = [];
        let
            /** Lightning pack */
            lightning: McpLightningPack | undefined;

        for (const offer of payment) {
            const
                coin = offer?.coin,
                chain = offer?.chain,
                key = `${coin}:${chain}`;
            if (coin == McpCoin.sats && chain == McpChain.lightning) {
                if (seen.has(key))
                    throw new Error(`payment ${key} is duplicated`);
                seen.add(key);
                if (
                    typeof offer?.amount != `number`
                    || !Number.isFinite(offer.amount)
                    || offer.amount <= 0
                ) throw new Error(
                    `payment ${key} amount must be a positive number`
                );
                if (!positiveInt(offer?.credits))
                    throw new Error(
                        `payment ${key} credits must be a positive whole number`
                    );
                if (!Number.isInteger(offer.amount))
                    throw new Error(
                        `payment ${key} sats must be a whole number`
                    );
                lightning = { sats: offer.amount, credits: offer.credits };
                continue;
            };
            try {
                if (seen.has(key))
                    throw new Error(`payment ${key} is duplicated`);
                seen.add(key);
                if (
                    typeof offer?.amount != `number`
                    || !Number.isFinite(offer.amount)
                    || offer.amount <= 0
                ) throw new Error(
                    `payment ${key} amount must be a positive number`
                );
                if (!positiveInt(offer?.credits))
                    throw new Error(
                        `payment ${key} credits must be a positive whole number`
                    );
                const
                    row = chainRows.find(entry =>
                        entry.coin == coin && entry.chain == chain
                    ),
                    payTo: string[] = Array.isArray(offer.payTo)
                        ? offer.payTo
                        : typeof offer.payTo == `string`
                            ? [offer.payTo]
                            : [];
                if (!row) throw new Error(`payment ${key} is unsupported`);
                if (!payTo.length)
                    throw new Error(
                        `payment ${key} payTo must list at least one 0x address`
                    );
                for (const address of payTo)
                    if (
                        typeof address != `string`
                        || !payToPattern.test(address)
                    ) throw new Error(
                        `payment ${key} payTo must be a 0x address`
                    );
                rows.push({
                    ...row,
                    amount: offer.amount,
                    credits: offer.credits,
                    payTo,
                });
            } catch (e) {
                evmErrors.push(e instanceof Error ? e : new Error(`${e}`));
            };
        };

        if (!lightning && evmErrors.length) throw evmErrors[0];
        if (!rows.length) return { lightning };
        try {
            return {
                lightning,
                evm: {
                    rows,
                    facilitator: facilitatorResolve({
                        facilitator: facilitator || defaultFacilitator,
                        rows,
                    }),
                },
            };
        } catch (e) {
            if (!lightning) throw e;
            console.log(
                `evm rail disabled`,
                e instanceof Error ? e.message : e,
            );
            return { lightning };
        };
    },
    /** Resolved server settings */
    configResolve = ({ config }: { config: McpSiteConfig }): McpSettings => {
        if (
            !Number.isInteger(config.port)
            || config.port < 0
            || config.port > 65535
        ) throw new Error(`port must be a whole number`);
        if (typeof config.publicUrl != `string` || !config.publicUrl.trim())
            throw new Error(`publicUrl is required`);
        if (typeof config.storageDir != `string` || !config.storageDir.trim())
            throw new Error(`storageDir is required`);
        if (typeof config.service?.name != `string` || !config.service.name)
            throw new Error(`service name is required`);

        const
            basePath = basePathResolve({ basePath: config.basePath }),
            tools = toolsResolve({ tools: config.tools, basePath }),
            declarative = tools.some(tool => !(`run` in tool)),
            origin = originResolve({ config, declarative }),
            install = installResolve({ install: config.install }),
            paid = tools.some(tool => tool.credits > 0),
            payment = paymentResolve({
                payment: config.payment,
                facilitator: config.facilitator,
            });

        if (paid && !payment)
            throw new Error(`payment is required for paid tools`);

        const limits = config.limits || {};

        return {
            port: config.port,
            publicUrl: config.publicUrl.replace(/\/+$/, ``),
            storageDir: config.storageDir.replace(/\/+$/, ``),
            service: config.service,
            tools,
            origin,
            resolve: config.resolve,
            install,
            payment,
            limits: {
                maxBody: limitOf({
                    value: limits.maxBody
                        ?? (limits.maxBodyMB
                            ? limits.maxBodyMB * 1024 * 1024
                            : undefined),
                    fallback: defaultLimits.maxBody,
                }),
                callPerMinute: limitOf({
                    value: limits.callPerMinute,
                    fallback: defaultLimits.callPerMinute,
                }),
                packPerHour: limitOf({
                    value: limits.packPerHour,
                    fallback: defaultLimits.packPerHour,
                }),
                sessionPerTenMinutes: limitOf({
                    value: limits.sessionPerTenMinutes,
                    fallback: defaultLimits.sessionPerTenMinutes,
                }),
                sessionMinutes: limitOf({
                    value: limits.sessionMinutes,
                    fallback: defaultLimits.sessionMinutes,
                }),
                sessionMax: limitOf({
                    value: limits.sessionMax,
                    fallback: defaultLimits.sessionMax,
                }),
                toolTimeoutMs: limitOf({
                    value: limits.toolTimeoutMs,
                    fallback: defaultLimits.toolTimeoutMs,
                }),
                lightningRetryMs: limitOf({
                    value: limits.lightningRetrySeconds
                        ? limits.lightningRetrySeconds * 1000
                        : undefined,
                    fallback: defaultLimits.lightningRetryMs,
                }),
                withdrawMaxTimeSeconds: limitOf({
                    value: limits.withdrawMaxTimeSeconds,
                    fallback: defaultLimits.withdrawMaxTimeSeconds,
                }),
            },
            allowedOrigins: config.allowedOrigins,
            aliases: (config.aliases || [])
                .map(alias => alias.startsWith(`/`) ? alias : `/${alias}`)
                .map(alias => alias.replace(/\/+$/, ``))
                .filter(alias => !!alias && alias != McpRoute.mcp),
        };
    };

export {
    configResolve,
    degreesignDomain,
    mcpRelayerUrl,
    mcpSettlementContracts,
};
