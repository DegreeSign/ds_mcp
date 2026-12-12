import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { bech32 } from 'bech32';
import { tN } from '@degreesign/utils';
import {
    McpChain,
    McpCoin,
    McpInstall,
    McpJsonObject,
    McpLightningClient,
    McpNode,
    McpResolver,
    McpServerConfig,
    McpSettings,
    McpTool,
    McpToolDefinition,
} from '../src/types';
import type {
    FixtureClient,
    FixtureFacilitator,
    FixtureOrigin,
    FixtureResRecord,
} from './types';

/** Secp256k1 module */
type Secp = typeof import('@noble/curves/secp256k1.js', {
    with: { 'resolution-mode': 'import' },
});

let
    /** Loaded curve, esm only */
    secp256k1: Secp[`secp256k1`] | undefined;

const
    /** Curve accessor */
    curveOf = (): Secp[`secp256k1`] => {
        if (!secp256k1) throw new Error(`fixtures are not initialised`);
        return secp256k1;
    },
    /** Load the esm curve */
    fixtureInit = async (): Promise<void> => {
        const load = new Function(
            `specifier`,
            `return import(specifier)`,
        ) as (specifier: string) => Promise<Secp>;
        secp256k1 = (await load(`@noble/curves/secp256k1.js`)).secp256k1;
    },
    /** Bech32 charset */
    charset = `qpzry9x8gf2tvdw0s3jn54khce6mua7l`,
    /** Temp folder */
    fixtureDir = (): string =>
        mkdtempSync(join(`/tmp/opencode`, `mcp_`)),
    /** Json of a text */
    fixtureJson = <T>(text?: string): T | undefined => {
        try {
            return JSON.parse(`${text || ``}`) as T;
        } catch {
            return;
        };
    },
    /** Hash of a value */
    fixtureHash = (value: string | Buffer): string =>
        createHash(`sha256`).update(value).digest(`hex`),
    /** Timestamp words */
    fixtureStamp = (time: number): number[] => {
        const words: number[] = [];
        for (let i = 6; i >= 0; i--)
            words.push(Math.floor(time / 2 ** (5 * i)) % 32);
        return words;
    },
    /** Padded 5-bit to byte words */
    fixtureBytes = (words: number[]): Buffer => {
        const out: number[] = [];
        let acc = 0, bits = 0;
        for (const word of words) {
            acc = (acc << 5) | (word & 31);
            bits += 5;
            while (bits >= 8) {
                bits -= 8;
                out.push((acc >> bits) & 255);
            };
        };
        if (bits > 0) out.push((acc << (8 - bits)) & 255);
        return Buffer.from(out);
    },
    /** 5-bit words of a number */
    fixtureWord = (value: number): number[] => {
        const words: number[] = [];
        let rest = value;
        do {
            words.unshift(rest % 32);
            rest = Math.floor(rest / 32);
        } while (rest > 0);
        return words;
    },
    /** Tagged field */
    fixtureTag = ({ code, words }: { code: number, words: number[] }) => [
        code,
        words.length >> 5,
        words.length & 31,
        ...words,
    ],
    /** Signed bolt11 invoice */
    fixtureInvoice = ({ secretKey, amountSat, descriptionHash, description, expirySeconds, paymentHash }: {
        secretKey: Uint8Array,
        amountSat: number,
        descriptionHash?: string,
        description?: string,
        expirySeconds: number,
        paymentHash: string,
    }): string => {
        const
            hrp = `lnbc${amountSat * 10}n`,
            words = [
                ...fixtureStamp(Math.floor(tN() / 1000)),
                ...fixtureTag({
                    code: 1,
                    words: bech32.toWords(
                        Buffer.from(paymentHash, `hex`),
                    ),
                }),
                ...(descriptionHash
                    ? fixtureTag({
                        code: 23,
                        words: bech32.toWords(
                            Buffer.from(descriptionHash, `hex`),
                        ),
                    })
                    : []),
                ...(description
                    ? fixtureTag({
                        code: 13,
                        words: bech32.toWords(
                            Buffer.from(description, `utf8`),
                        ),
                    })
                    : []),
                ...fixtureTag({
                    code: 6,
                    words: fixtureWord(expirySeconds),
                }),
            ],
            message = fixtureHash(Buffer.concat([
                Buffer.from(hrp, `utf8`),
                fixtureBytes(words),
            ])),
            recovered = curveOf().sign(
                Buffer.from(message, `hex`),
                secretKey,
                { format: `recovered`, prehash: false },
            ),
            signature = Buffer.concat([
                Buffer.from(recovered.subarray(1)),
                Buffer.from(recovered.subarray(0, 1)),
            ]);
        return bech32.encode(
            hrp,
            [...words, ...bech32.toWords(Buffer.from(signature))],
            5000,
        );
    },
    /** Fake lightning client */
    fixtureClient = (): FixtureClient => {
        const
            secretKey = curveOf().utils.randomSecretKey(),
            nodeId = Buffer.from(
                curveOf().getPublicKey(secretKey, true),
            ).toString(`hex`),
            state = {
                paid: false,
                invoiceId: ``,
                preimage: ``,
                hashes: new Map<string, string>(),
                balanceSat: 100000,
                sent: [] as object[],
            },
            client: McpLightningClient = {
                fundsData: (() => ({
                    nodeId,
                    chain: `mainnet`,
                    channels: [],
                    blockHeight: 1,
                    version: `fake`,
                })) as McpLightningClient[`fundsData`],
                invoiceNew: ({
                    amountSat,
                    descriptionHash,
                    description,
                    expirySeconds,
                }) => {
                    if (!descriptionHash && !description) return;
                    const
                        preimage = randomBytes(32).toString(`hex`),
                        invoiceId = fixtureHash(
                            Buffer.from(preimage, `hex`),
                        ),
                        invoiceString = fixtureInvoice({
                            secretKey,
                            amountSat,
                            descriptionHash,
                            description,
                            expirySeconds: expirySeconds || 300,
                            paymentHash: invoiceId,
                        });
                    state.invoiceId = invoiceId;
                    state.preimage = preimage;
                    state.hashes.set(invoiceId, preimage);
                    state.paid = false;
                    return { invoiceString, invoiceId };
                },
                invoiceStatus: () => ({
                    type: `incoming_payment`,
                    subType: `lightning`,
                    paymentHash: state.invoiceId,
                    preimage: state.preimage,
                    description: ``,
                    invoice: ``,
                    isPaid: state.paid,
                    isExpired: false,
                    requestedSat: 21,
                    receivedSat: 21,
                    fees: 0,
                    expiresAt: tN() + 300000,
                    completedAt: tN(),
                    createdAt: tN(),
                }),
                fundsBalance: () => ({
                    balanceSat: state.balanceSat,
                    feeCreditSat: 0,
                }),
                fundsWithdraw: (request) => {
                    state.sent.push(request);
                    state.balanceSat -= request.amountSat;
                    return {
                        recipientAmountSat: request.amountSat,
                        routingFeeSat: 1,
                        paymentId: `pay_${state.sent.length}`,
                        paymentHash: fixtureHash(
                            `withdraw_${state.sent.length}`,
                        ),
                        paymentPreimage: `22`.repeat(32),
                    };
                },
                fundsIncoming: () => [],
                fundsOutgoing: () => [],
                zapProcess: () => undefined,
            };
        return { client, nodeId, state };
    },
    /** Fake node wrapper */
    fixtureNode = ({ fake }: { fake: FixtureClient }): McpNode => ({
        ready: () => true,
        client: () => fake.client,
    }),
    /** Offline node */
    fixtureNodeOff = (): McpNode => ({
        ready: () => false,
        client: () => undefined,
    }),
    /** Response stub */
    fixtureRes = (): {
        record: FixtureResRecord,
        res: ServerResponse,
    } => {
        const record: FixtureResRecord = {
            status: 0,
            headers: {},
            text: ``,
        };
        const res = {
            writeHead: (status: number, headers?: Record<string, string>) => {
                record.status = status;
                record.headers = headers || {};
                return res;
            },
            end: (chunk?: string) => {
                record.text = `${chunk || ``}`;
            },
        } as unknown as ServerResponse;
        return { record, res };
    },
    /** Tool fixture */
    fixtureTools = (): McpToolDefinition[] => [{
        name: `free_lookup`,
        description: `Free lookup.`,
        credits: 0,
        inputSchema: {
            type: `object`,
            properties: { id: { type: `string` } },
            required: [`id`],
            additionalProperties: false,
        },
        run: ({ args }) => ({ record: args.id }),
    }, {
        name: `paid_lookup`,
        description: `Paid lookup.`,
        credits: 2,
        inputSchema: {
            type: `object`,
            properties: { id: { type: `string` } },
            required: [`id`],
            additionalProperties: false,
        },
        run: ({ args }) => ({ record: args.id }),
    }, {
        name: `paid_throw`,
        description: `Throwing tool.`,
        credits: 1,
        run: () => {
            throw new Error(`boom`);
        },
    }, {
        name: `paid_slow`,
        description: `Slow tool.`,
        credits: 1,
        timeoutMs: 20,
        run: async () => await new Promise((resolve) => {
            setTimeout(() => resolve({ late: true }), 200);
        }),
    }],
    /** Config fixture */
    fixtureConfig = ({ storageDir, port, tools, payment, origin, resolve, install, facilitator }: {
        storageDir: string,
        port?: number,
        tools?: McpTool[],
        payment?: McpServerConfig[`payment`],
        origin?: string,
        resolve?: McpResolver,
        install?: McpInstall,
        facilitator?: string,
    }): McpServerConfig => ({
        port: port || 0,
        publicUrl: `https://mcp.example.com`,
        storageDir,
        service: {
            name: `example`,
            title: `Example API`,
            docs: `https://example.com/agents`,
            version: `1.0.0`,
        },
        tools: tools || fixtureTools(),
        origin,
        resolve,
        install,
        payment: payment || [{
            coin: McpCoin.sats,
            chain: McpChain.lightning,
            amount: 21,
            credits: 20,
        }],
        facilitator,
        allowedOrigins: [`https://example.com`],
    }),
    /** Settings fixture */
    fixtureSettings = ({ storageDir, evm }: {
        storageDir: string,
        evm?: string,
    }): McpSettings => ({
        port: 0,
        publicUrl: `https://mcp.example.com`,
        storageDir,
        service: {
            name: `example`,
            docs: `https://example.com/agents`,
            version: `1.0.0`,
        },
        tools: fixtureTools(),
        payment: {
            lightning: {
                sats: 21,
                credits: 20,
            },
            evm: evm
                ? {
                    rows: [{
                        coin: McpCoin.usdc,
                        chain: McpChain.base,
                        network: `eip155:8453`,
                        asset: `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`,
                        name: `USD Coin`,
                        version: `2`,
                        decimals: 6,
                        amount: 0.05,
                        credits: 20,
                        payTo: `0x1111111111111111111111111111111111111111`,
                    }],
                    facilitator: evm,
                    facilitatorTimeoutMs: 2000,
                }
                : undefined,
        },
        limits: {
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
    }),
    /** Mock facilitator */
    fixtureFacilitator = async ({ network, payTo, amount }: {
        network: string,
        payTo: string,
        amount: string,
    }): Promise<FixtureFacilitator> => {
        const
            seen = new Set<string>(),
            state = {
                verify: 0,
                settle: 0,
                expired: false,
            },
            server = createServer((
                req: IncomingMessage,
                res: ServerResponse,
            ) => {
                const reply = (body: object) => {
                    res.writeHead(200, { 'content-type': `application/json` });
                    res.end(JSON.stringify(body));
                };
                if (req.url == `/supported`) {
                    reply({
                        kinds: [{
                            x402Version: 2,
                            scheme: `exact`,
                            network,
                        }],
                        extensions: [],
                        signers: {},
                    });
                    return;
                };

                let text = ``;
                req.on(`data`, (chunk: Buffer) => {
                    text += chunk.toString();
                });
                req.on(`end`, () => {
                    const
                        body = fixtureJson<{
                            paymentPayload?: {
                                payload?: {
                                    authorization?: {
                                        nonce?: string,
                                        to?: string,
                                        value?: string,
                                    },
                                },
                            },
                        }>(text),
                        authorization = body?.paymentPayload?.payload
                            ?.authorization,
                        reason = state.expired
                            ? `authorization_expired`
                            : authorization?.to != payTo
                                ? `pay_to_mismatch`
                                : authorization?.value != amount
                                    ? `amount_mismatch`
                                    : ``;

                    if (req.url == `/verify`) {
                        state.verify++;
                        reply(reason
                            ? { isValid: false, invalidReason: reason }
                            : { isValid: true, payer: `0xpayer` });
                        return;
                    };

                    if (req.url != `/settle`) {
                        res.writeHead(404);
                        res.end();
                        return;
                    };

                    const nonce = `${authorization?.nonce || ``}`;
                    if (reason) {
                        reply({
                            success: false,
                            errorReason: reason,
                            transaction: ``,
                            network,
                        });
                        return;
                    };
                    if (seen.has(nonce)) {
                        reply({
                            success: false,
                            errorReason: `duplicate_nonce`,
                            transaction: ``,
                            network,
                        });
                        return;
                    };
                    seen.add(nonce);
                    state.settle++;
                    reply({
                        success: true,
                        transaction: `0xtx${state.settle}`,
                        network,
                        payer: `0xpayer`,
                    });
                });
            }),
            url = await new Promise<string>((resolve) => {
                server.listen(0, `127.0.0.1`, () => {
                    const address = server.address();
                    const port = typeof address == `object` && address
                        ? address.port
                        : 0;
                    resolve(`http://127.0.0.1:${port}`);
                });
            });

        return {
            url,
            state,
            server,
            close: () => new Promise<void>(resolve => {
                server.close(() => resolve());
            }),
        };
    },
    /** Mock data origin */
    fixtureOrigin = async (): Promise<FixtureOrigin> => {
        const
            server = createServer((
                req: IncomingMessage,
                res: ServerResponse,
            ) => {
                if (req.url != `/data`) {
                    res.writeHead(500, { 'content-type': `application/json` });
                    res.end(JSON.stringify({ e: `boom` }));
                    return;
                };

                let text = ``;
                req.on(`data`, (chunk: Buffer) => {
                    text += chunk.toString();
                });
                req.on(`end`, () => {
                    res.writeHead(200, { 'content-type': `application/json` });
                    res.end(JSON.stringify({
                        route: `data`,
                        method: `${req.method || ``}`,
                        args: fixtureJson<McpJsonObject>(text) || {},
                    }));
                });
            }),
            url = await new Promise<string>((resolve) => {
                server.listen(0, `127.0.0.1`, () => {
                    const address = server.address();
                    const port = typeof address == `object` && address
                        ? address.port
                        : 0;
                    resolve(`http://127.0.0.1:${port}`);
                });
            });

        return {
            url,
            server,
            close: () => new Promise<void>(resolve => {
                server.close(() => resolve());
            }),
        };
    },
    /** Tool call body */
    fixtureToolBody = ({ name, args, id }: {
        name: string,
        args?: McpJsonObject,
        id?: number,
    }): McpJsonObject => ({
        jsonrpc: `2.0`,
        id: id || 1,
        method: `tools/call`,
        params: {
            name,
            arguments: args || {},
        },
    });

export {
    fixtureInit,
    fixtureDir,
    fixtureJson,
    fixtureHash,
    fixtureClient,
    fixtureNode,
    fixtureNodeOff,
    fixtureRes,
    fixtureConfig,
    fixtureSettings,
    fixtureTools,
    fixtureToolBody,
    fixtureFacilitator,
    fixtureOrigin,
};
