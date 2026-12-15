import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { bech32 } from 'bech32';
import {
    AbiCoder,
    Interface,
    Transaction,
    Wallet,
} from 'ethers';
import { encodePaymentSignatureHeader } from '@x402/core/http';
import { tN } from '@degreesign/utils';
import {
    McpChain,
    McpCoin,
    McpEvmAuthorization,
    McpFacilitatorConfig,
    McpInstall,
    McpJsonObject,
    McpLightningClient,
    McpNetwork,
    McpNode,
    McpResolver,
    McpServerConfig,
    McpSettings,
    McpTool,
    McpToolDefinition,
} from '../src/types';
import type { PaymentPayload, PaymentRequirements } from '@x402/core/types';
import type {
    FixtureClient,
    FixtureRpc,
    FixtureRpcRequest,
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
    /** Test relayer key */
    fixtureRelayerKey = `0x${`22`.repeat(32)}`,
    /** Test payer wallet */
    fixturePayer = new Wallet(`0x${`11`.repeat(32)}`),
    /** Eip-712 authorization types */
    fixtureAuthorizationTypes = {
        TransferWithAuthorization: [
            { name: `from`, type: `address` },
            { name: `to`, type: `address` },
            { name: `value`, type: `uint256` },
            { name: `validAfter`, type: `uint256` },
            { name: `validBefore`, type: `uint256` },
            { name: `nonce`, type: `bytes32` },
        ],
    },
    /** Usdc eip-3009 interface */
    fixtureUsdcInterface = new Interface([
        `function authorizationState(address authorizer, bytes32 nonce) view returns (bool)`,
        `function balanceOf(address account) view returns (uint256)`,
        `function transferWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, uint8 v, bytes32 r, bytes32 s)`,
    ]),
    /** Config fixture */
    fixtureConfig = ({ storageDir, port, tools, payment, origin, resolve, install, facilitator }: {
        storageDir: string,
        port?: number,
        tools?: McpTool[],
        payment?: McpServerConfig[`payment`],
        origin?: string,
        resolve?: McpResolver,
        install?: McpInstall,
        facilitator?: McpFacilitatorConfig,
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
    fixtureSettings = ({ storageDir, rpcUrl }: {
        storageDir: string,
        rpcUrl?: string,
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
            evm: rpcUrl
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
                        payTo: [`0x1111111111111111111111111111111111111111`],
                    }],
                    facilitator: {
                        rpc: { [`eip155:8453`]: [rpcUrl] },
                        relayerKey: fixtureRelayerKey,
                        timeoutMs: 2000,
                    },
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
    /** Facilitator config fixture */
    fixtureFacilitatorConfig = ({ rpcUrl, network = `eip155:8453` }: {
        rpcUrl: string,
        network?: McpNetwork,
    }): McpFacilitatorConfig => ({
        rpc: { [network]: [rpcUrl] },
        relayerKey: fixtureRelayerKey,
    }),
    /** Mock rpc */
    fixtureRpc = async ({ network }: {
        network: string,
    }): Promise<FixtureRpc> => {
        const
            chainId = Number(network.split(`:`)[1]),
            coder = AbiCoder.defaultAbiCoder(),
            receipts = new Map<string, object>(),
            state = {
                authorizationReads: 0,
                balanceReads: 0,
                settle: 0,
                used: false,
                balance: BigInt(`1000000000000`),
                transactions: [] as string[],
            },
            handle = (request: FixtureRpcRequest): object => {
                const
                    id = request.id ?? null,
                    method = request.method || ``,
                    params = request.params || [],
                    ok = (result: string | object | null) => ({
                        jsonrpc: `2.0`,
                        id,
                        result,
                    }),
                    fail = (message: string) => ({
                        jsonrpc: `2.0`,
                        id,
                        error: { code: -32601, message },
                    });
                switch (method) {
                    case `eth_chainId`:
                        return ok(`0x${chainId.toString(16)}`);
                    case `eth_blockNumber`:
                        return ok(`0x1`);
                    case `eth_gasPrice`:
                    case `eth_maxPriorityFeePerGas`:
                        return ok(`0x3b9aca00`);
                    case `eth_getTransactionCount`:
                        return ok(`0x0`);
                    case `eth_estimateGas`:
                        return ok(`0x5208`);
                    case `eth_getBlockByNumber`:
                        return ok({
                            hash: `0x${`33`.repeat(32)}`,
                            parentHash: `0x${`44`.repeat(32)}`,
                            number: `0x1`,
                            timestamp: `0x65000000`,
                            nonce: `0x0000000000000000`,
                            difficulty: `0x0`,
                            gasLimit: `0x1c9c380`,
                            gasUsed: `0x0`,
                            miner: `0x${`00`.repeat(20)}`,
                            extraData: `0x`,
                            transactions: [],
                            baseFeePerGas: `0x3b9aca00`,
                            logsBloom: `0x${`00`.repeat(256)}`,
                            sha3Uncles: `0x${`55`.repeat(32)}`,
                            stateRoot: `0x${`66`.repeat(32)}`,
                            transactionsRoot: `0x${`77`.repeat(32)}`,
                            receiptsRoot: `0x${`88`.repeat(32)}`,
                            size: `0x1`,
                            uncles: [],
                            totalDifficulty: `0x0`,
                            mixHash: `0x${`99`.repeat(32)}`,
                            withdrawalsRoot: `0x${`aa`.repeat(32)}`,
                            blobGasUsed: `0x0`,
                            excessBlobGas: `0x0`,
                            withdrawals: [],
                        });
                    case `eth_call`: {
                        const tx = params[0] as {
                            data?: string,
                        } | undefined;
                        const data = `${tx?.data || ``}`;
                        const
                            authSelector = fixtureUsdcInterface
                                .getFunction(`authorizationState`)?.selector,
                            balanceSelector = fixtureUsdcInterface
                                .getFunction(`balanceOf`)?.selector;
                        if (authSelector && data.startsWith(authSelector)) {
                            state.authorizationReads++;
                            return ok(coder.encode([`bool`], [state.used]));
                        };
                        if (balanceSelector && data.startsWith(balanceSelector)) {
                            state.balanceReads++;
                            return ok(coder.encode([`uint256`], [state.balance]));
                        };
                        return fail(`unsupported call`);
                    }
                    case `eth_sendRawTransaction`: {
                        const raw = `${params[0] || ``}`;
                        let tx: Transaction;
                        try {
                            tx = Transaction.from(raw);
                        } catch {
                            return fail(`invalid transaction`);
                        };
                        const parsed = tx.data
                            ? fixtureUsdcInterface.parseTransaction({
                                data: tx.data,
                            })
                            : null;
                        if (parsed?.name != `transferWithAuthorization`)
                            return fail(`unsupported transaction`);
                        state.settle++;
                        const hash = tx.hash;
                        if (!hash) return fail(`missing transaction hash`);
                        state.transactions.push(hash);
                        receipts.set(hash, {
                            transactionHash: hash,
                            blockHash: `0x${`22`.repeat(32)}`,
                            blockNumber: `0x1`,
                            transactionIndex: `0x0`,
                            from: tx.from || `0x${`00`.repeat(20)}`,
                            to: tx.to,
                            cumulativeGasUsed: `0x5208`,
                            gasUsed: `0x5208`,
                            contractAddress: null,
                            logs: [],
                            logsBloom: `0x${`00`.repeat(256)}`,
                            status: `0x1`,
                            effectiveGasPrice: `0x3b9aca00`,
                            type: `0x2`,
                        });
                        return ok(hash);
                    }
                    case `eth_getTransactionReceipt`: {
                        const hash = `${params[0] || ``}`;
                        return ok(receipts.get(hash) || null);
                    }
                    default:
                        return fail(`unsupported method ${method}`);
                };
            },
            server = createServer((
                req: IncomingMessage,
                res: ServerResponse,
            ) => {
                let text = ``;
                req.on(`data`, (chunk: Buffer) => {
                    text += chunk.toString();
                });
                req.on(`end`, () => {
                    const
                        body = fixtureJson<FixtureRpcRequest | FixtureRpcRequest[]>(text),
                        reply = Array.isArray(body)
                            ? body.map(entry => handle(entry))
                            : handle(body || {});
                    res.writeHead(200, { 'content-type': `application/json` });
                    res.end(JSON.stringify(reply));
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
    /** Signed payment header */
    fixturePaymentHeader = async ({ payer, accepted, authorization }: {
        payer: Wallet,
        accepted: PaymentRequirements,
        authorization: Omit<McpEvmAuthorization, `signature`>,
    }): Promise<string> => {
        const
            chainId = Number(accepted.network.split(`:`)[1]),
            name = `${accepted.extra?.name || `USD Coin`}`,
            version = `${accepted.extra?.version || `2`}`,
            signature = await payer.signTypedData(
                {
                    name,
                    version,
                    chainId,
                    verifyingContract: accepted.asset,
                },
                fixtureAuthorizationTypes,
                {
                    from: authorization.from,
                    to: authorization.to,
                    value: BigInt(authorization.value),
                    validAfter: authorization.validAfter,
                    validBefore: authorization.validBefore,
                    nonce: authorization.nonce,
                },
            );
        return encodePaymentSignatureHeader({
            x402Version: 2,
            accepted,
            payload: { signature, authorization },
        } as PaymentPayload);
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
    fixtureFacilitatorConfig,
    fixtureRelayerKey,
    fixturePayer,
    fixtureRpc,
    fixturePaymentHeader,
    fixtureOrigin,
};
