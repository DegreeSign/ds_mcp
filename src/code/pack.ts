import type { ServerResponse } from 'node:http';
import {
    LN402Dialect,
    LN402_VERSION,
    ln402Challenge,
    ln402CredentialToPayload,
    ln402ParseAuthorization,
    ln402PayloadFromHeader,
    ln402RequiredToHeader,
    ln402Settle,
    ln402SettleToHeader,
} from '@coinexams/lightning';
import type {
    LN402Challenge,
    LN402Required,
    LN402Requirements,
} from '@coinexams/lightning';
import { oneHr } from '@degreesign/utils';
import {
    McpAccept,
    McpBodyType,
    McpChain,
    McpError,
    McpHeader,
    McpJsonObject,
    McpNetwork,
    McpPackDeps,
    McpPackRes,
    McpPaymentRequired,
    McpRateTag,
    McpReplyBody,
    McpRequest,
    McpRoute,
    McpSettings,
} from '../types';

const
    /** Lightning accept from node requirements */
    packLightningAccept = ({ requirements, credits }: {
        requirements: LN402Requirements,
        credits: number,
    }): McpAccept => ({
        scheme: requirements.scheme,
        network: requirements.network as McpNetwork,
        asset: requirements.asset,
        amount: requirements.amount,
        payTo: requirements.payTo,
        maxTimeoutSeconds: requirements.maxTimeoutSeconds,
        extra: {
            ...requirements.extra,
            credits,
        },
    }),
    /** Pack resource url */
    packUrlOf = ({ settings }: { settings: McpSettings }): string =>
        `${settings.publicUrl}${McpRoute.pack}`,
    /** Pack refusal status */
    packStatus: Record<string, number> = {
        [McpError.invalid]: 400,
        [McpError.expired]: 200,
        [McpError.rateLimited]: 429,
        [McpError.unavailable]: 503,
    },
    /** Json reply */
    packReply = ({ res, data, status }: {
        res: ServerResponse,
        data: McpReplyBody | McpPackRes,
        status: number,
    }) => {
        res.writeHead(status, { [McpHeader.contentType]: McpBodyType.json });
        res.end(JSON.stringify(data));
    },
    /** Refused reply */
    packRefuse = ({ res, data }: {
        res: ServerResponse,
        data: McpReplyBody,
    }) => packReply({
        res,
        data,
        status: packStatus[data.e || McpError.invalid] || 400,
    }),
    /** Unavailable reply */
    packUnavailable = ({ res }: { res: ServerResponse }) => packRefuse({
        res,
        data: { e: McpError.unavailable },
    }),
    /** 402 advert reply */
    packAdvert = ({ deps, req, res, challenge, evmAccepts, error }: {
        deps: McpPackDeps,
        req: McpRequest,
        res: ServerResponse,
        challenge?: LN402Challenge,
        evmAccepts: McpAccept[],
        error?: string,
    }) => {
        const
            settings = deps.settings,
            lightning = settings.payment?.lightning,
            rows = deps.pricing.payment,
            accepts: McpAccept[] = [
                ...(challenge
                    ? [packLightningAccept({
                        requirements: challenge.requirements,
                        credits: lightning?.credits || 0,
                    })]
                    : []),
                ...evmAccepts,
            ],
            body: McpPaymentRequired = challenge
                ? {
                    ...challenge.required,
                    accepts,
                    error,
                    extensions: {
                        docs: deps.pricing.docs,
                        expiresAt: challenge.expiresAt,
                    },
                }
                : {
                    x402Version: LN402_VERSION,
                    error,
                    resource: {
                        url: packUrlOf({ settings }),
                        description: `${settings.service.name} MCP credit pack`,
                        mimeType: McpBodyType.json,
                        serviceName: settings.service.name,
                    },
                    accepts,
                },
            accepted = `${req.headers[McpHeader.accept] || ``}`,
            json = !accepted
                || accepted.includes(McpBodyType.json)
                || accepted.includes(`*/*`),
            lines = [
                `${settings.service.name} MCP credit pack`,
                ...rows.map(row => row.chain == McpChain.lightning
                    ? `price: ${row.amount} sats, ${row.credits} credits`
                    : `price: ${row.amount} ${row.coin}, ${row.credits} credits`
                ),
                challenge?.requirements?.network
                    ? `network: ${challenge.requirements.network}`
                    : ``,
                `resource: ${body.resource.url}`,
                error ? `error: ${error}` : ``,
                `docs: ${deps.pricing.docs}`,
            ].filter(line => !!line);

        // advert header carries every accept
        const header = ln402RequiredToHeader(
            body as unknown as LN402Required,
        );

        res.writeHead(402, {
            [McpHeader.contentType]: json ? McpBodyType.json : McpBodyType.text,
            ...(challenge ? challenge.headers : {}),
            ...(header ? { [McpHeader.paymentRequired]: header } : {}),
        });
        res.end(json ? JSON.stringify(body) : lines.join(`\n`));
    },
    /** Sell one credit pack */
    packProcess = async ({ deps, req, res, ips }: {
        deps: McpPackDeps,
        req: McpRequest,
        res: ServerResponse,
        ips: string,
    }) => {
        try {
            const
                settings = deps.settings,
                body: McpJsonObject = req.body || {},
                payment = settings.payment,
                lightning = payment?.lightning,
                node = deps.node.client();

            if (!deps.rate.allow({
                key: `${McpRateTag.pack}:${ips}`,
                max: settings.limits.packPerHour,
                windowMs: oneHr,
            })) {
                packRefuse({ res, data: { e: McpError.rateLimited } });
                return;
            };

            if (!payment) {
                packUnavailable({ res });
                return;
            };

            const
                url = packUrlOf({ settings }),
                binding = {
                    method: `POST`,
                    url,
                    body: JSON.stringify(body),
                };
            let challenge: LN402Challenge | undefined;

            if (lightning && node) {
                challenge = ln402Challenge(node, {
                    amountSat: lightning.sats,
                    req: binding,
                    resource: {
                        description: `${settings.service.name} mcp credit pack`,
                        mimeType: McpBodyType.json,
                        serviceName: settings.service.name,
                    },
                    macaroon: deps.macaroon,
                    store: deps.store,
                    dialects: [LN402Dialect.L402, LN402Dialect.X402],
                });
                if (!challenge) {
                    packUnavailable({ res });
                    return;
                };
            };

            const accepts = deps.evm ? await deps.evm.accepts() : [];
            if (!challenge && !accepts.length) {
                packUnavailable({ res });
                return;
            };

            /** Mint one key and reply */
            const grant = ({ credits, header }: {
                credits: number,
                header?: string,
            }) => {
                const
                    mint = deps.ledger.grant({
                        credits,
                        name: `credit pack`,
                    }),
                    headers: Record<string, string> = {
                        [McpHeader.contentType]: McpBodyType.json,
                    };
                if (!mint) {
                    packUnavailable({ res });
                    return;
                };
                if (header) headers[McpHeader.paymentResponse] = header;
                res.writeHead(200, headers);
                res.end(JSON.stringify(mint));
            };

            const
                signatureHeader = `${
                    req.headers[McpHeader.paymentSignature] || ``
                }`.trim(),
                authorization = `${req.headers[McpHeader.authorization] || ``}`
                    .trim(),
                credential = ln402ParseAuthorization(authorization),
                credentialPayload = credential && challenge
                    ? ln402CredentialToPayload(
                        credential,
                        challenge.requirements,
                    )
                    : undefined,
                signaturePayload = signatureHeader
                    ? ln402PayloadFromHeader(signatureHeader)
                    : undefined,
                payload = signaturePayload || credentialPayload;

            // lightning accept, either dialect
            if (payload && challenge) {
                const settle = ln402Settle(payload, challenge.requirements, {
                    req: binding,
                    store: deps.store,
                    macaroon: deps.macaroon,
                });
                if (!settle) {
                    packUnavailable({ res });
                    return;
                };
                if (!settle.success) {
                    packAdvert({
                        deps,
                        req,
                        res,
                        challenge,
                        evmAccepts: accepts,
                        error: settle.errorReason,
                    });
                    return;
                };
                grant({
                    credits: lightning?.credits || 0,
                    header: ln402SettleToHeader(settle),
                });
                return;
            };

            // stablecoin accept
            if (signatureHeader) {
                if (!deps.evm) {
                    packAdvert({
                        deps,
                        req,
                        res,
                        challenge,
                        evmAccepts: accepts,
                        error: `evm_unavailable`,
                    });
                    return;
                };
                const settled = await deps.evm.settle({
                    header: signatureHeader,
                });
                if (!settled.success || !settled.credits) {
                    packAdvert({
                        deps,
                        req,
                        res,
                        challenge,
                        evmAccepts: accepts,
                        error: settled.error || `settlement_failed`,
                    });
                    return;
                };
                grant({
                    credits: settled.credits,
                    header: settled.header,
                });
                return;
            };

            packAdvert({ deps, req, res, challenge, evmAccepts: accepts });
        } catch (e) {
            console.log(`pack process failed`, e);
            packUnavailable({ res });
        };
    };

export {
    packLightningAccept,
    packProcess,
    packUrlOf,
};
