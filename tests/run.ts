import { existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { ln402Macaroon, ln402Replay } from '@coinexams/lightning';
import {
    decodePaymentRequiredHeader,
    encodePaymentSignatureHeader,
} from '@x402/core/http';
import type { PaymentPayload, PaymentRequirements } from '@x402/core/types';
import { tN } from '@degreesign/utils';
import { authHmac, authSign, authVerify } from '../src/core/auth';
import { catalogBuild, catalogPricing } from '../src/catalog/catalog';
import { configResolve } from '../src/catalog/config';
import { EvmSettler } from '../src/payments/evm';
import { Ledger } from '../src/state/ledger';
import { ManifestSource } from '../src/payments/x402';
import { packProcess } from '../src/payments/pack';
import { RateLimiter } from '../src/core/rate';
import { rpcDispatch } from '../src/gateway/rpc';
import { secretsLoad } from '../src/core/secrets';
import { sessionProcess } from '../src/gateway/session';
import { startMcpServer } from '../src/gateway/server';
import { Stats, statsRead } from '../src/state/stats';
import { withdrawRun } from '../src/payments/withdraw';
import { cliParse } from '../src/cli';
import {
    McpBalanceData,
    McpChain,
    McpCoin,
    McpFile,
    McpInstall,
    McpJsonObject,
    McpManifestRoute,
    McpPackDeps,
    McpRelayerSettleRequest,
    McpRpcRequest,
    McpServerConfig,
    McpServiceManifest,
    McpSessionDeps,
    McpSessionPoll,
    McpSettings,
    McpToolDeclaration,
    McpWithdrawDeps,
    McpWithdrawError,
} from '../src/types';
import {
    fixtureClient,
    fixtureConfig,
    fixtureDir,
    fixtureFacilitatorConfig,
    fixtureInit,
    fixtureJson,
    fixtureNode,
    fixtureNodeOff,
    fixtureOrigin,
    fixturePayer,
    fixturePaymentHeader,
    fixtureRelayerKey,
    fixtureRes,
    fixtureRpc,
    fixtureSettings,
    fixtureToolBody,
    fixtureTools,
} from './fixtures';

let
    passed = 0,
    failed = 0,
    skipped = 0;

const
    /** Record one check */
    check = ({ label, ok, detail }: {
        label: string,
        ok: boolean,
        detail?: string,
    }) => {
        if (ok) passed++;
        else failed++;
        console.log(
            `${ok ? `PASS` : `FAIL`} ${label}${ok || !detail ? `` : `: ${detail}`}`,
        );
    },
    /** Expect a throw */
    checkThrows = ({ label, run }: {
        label: string,
        run: () => void,
    }) => {
        try {
            run();
            check({ label, ok: false, detail: `did not throw` });
        } catch {
            check({ label, ok: true });
        };
    },
    /** Secrets of a folder */
    secretsOf = ({ storageDir }: { storageDir: string }) =>
        secretsLoad({ storageDir }),
    /** Ledger of a folder */
    ledgerOf = ({ storageDir }: { storageDir: string }) => {
        const secrets = secretsOf({ storageDir });
        return new Ledger({
            storageDir,
            hmacSecret: secrets.hmacSecret,
        });
    },
    /** Signed body */
    signBody = ({ body, hmac }: {
        body: McpJsonObject,
        hmac: string,
    }): McpJsonObject => {
        const signed = { ...body };
        signed.signature = authSign({
            hmac,
            body: signed as unknown as McpRpcRequest,
        });
        return signed;
    },
    /** Wait for a port */
    waitForPort = async ({ url }: { url: string }) => {
        for (let i = 0; i < 60; i++) {
            const ready = await fetch(url).then(
                () => true,
                () => false,
            );
            if (ready) return true;
            await new Promise<void>(resolve => setTimeout(resolve, 50));
        };
        return false;
    },
    /** Post json */
    postJson = async ({ url, body, headers }: {
        url: string,
        body: unknown,
        headers?: Record<string, string>,
    }) => {
        const res = await fetch(url, {
            method: `POST`,
            headers: {
                'content-type': `application/json`,
                ...(headers || {}),
            },
            body: typeof body == `string` ? body : JSON.stringify(body),
        });
        const text = await res.text();
        return {
            status: res.status,
            headers: res.headers,
            text,
            data: fixtureJson<Record<string, unknown>>(text),
        };
    },
    /** Tool reply text */
    replyText = ({ data }: {
        data?: Record<string, unknown>,
    }): string | undefined => (data as {
        result?: { content?: { text?: string }[] },
    } | undefined)?.result?.content?.[0]?.text;

/** Config validation */
const configSuite = () => {
    const storageDir = fixtureDir();

    const resolved = configResolve({ config: fixtureConfig({ storageDir }) });
    check({
        label: `config resolves`,
        ok: resolved.tools.length === 4
            && resolved.limits.maxBody === 64 * 1024,
    });
    check({
        label: `config strips url slash`,
        ok: resolved.publicUrl === `https://mcp.example.com`,
    });

    checkThrows({
        label: `config rejects bad tool name`,
        run: () => configResolve({
            config: fixtureConfig({
                storageDir,
                tools: [{
                    name: `Bad-Name`,
                    description: `x`,
                    credits: 0,
                    run: () => ({}),
                }],
            }),
        }),
    });
    checkThrows({
        label: `config rejects duplicate tool`,
        run: () => configResolve({
            config: fixtureConfig({
                storageDir,
                tools: [
                    { name: `a_tool`, description: `x`, credits: 0, run: () => ({}) },
                    { name: `a_tool`, description: `y`, credits: 0, run: () => ({}) },
                ],
            }),
        }),
    });
    checkThrows({
        label: `config rejects reserved tool`,
        run: () => configResolve({
            config: fixtureConfig({
                storageDir,
                tools: [{
                    name: `get_balance`,
                    description: `x`,
                    credits: 0,
                    run: () => ({}),
                }],
            }),
        }),
    });
    checkThrows({
        label: `config rejects negative credits`,
        run: () => configResolve({
            config: fixtureConfig({
                storageDir,
                tools: [{
                    name: `a_tool`,
                    description: `x`,
                    credits: -1,
                    run: () => ({}),
                }],
            }),
        }),
    });

    const unpaid = fixtureConfig({ storageDir });
    delete unpaid.payment;
    checkThrows({
        label: `config rejects paid without payment`,
        run: () => configResolve({ config: unpaid }),
    });

    const
        paymentOf = (payment: McpServerConfig[`payment`]) =>
            configResolve({
                config: fixtureConfig({
                    storageDir,
                    payment,
                    facilitator: {
                        rpc: {
                            [`eip155:8453`]: `http://127.0.0.1:8545`,
                            [`eip155:137`]: `http://127.0.0.1:8545`,
                        },
                        relayerKey: fixtureRelayerKey,
                    },
                }),
            });

    checkThrows({
        label: `config rejects duplicate rail`,
        run: () => paymentOf([
            {
                coin: McpCoin.sats,
                chain: McpChain.lightning,
                amount: 21,
                credits: 20,
            },
            {
                coin: McpCoin.sats,
                chain: McpChain.lightning,
                amount: 21,
                credits: 20,
            },
        ]),
    });
    checkThrows({
        label: `config rejects bad amount`,
        run: () => paymentOf([{
            coin: McpCoin.sats,
            chain: McpChain.lightning,
            amount: 0,
            credits: 20,
        }]),
    });
    checkThrows({
        label: `config rejects bad credits`,
        run: () => paymentOf([{
            coin: McpCoin.sats,
            chain: McpChain.lightning,
            amount: 21,
            credits: 0,
        }]),
    });
    checkThrows({
        label: `config rejects unknown pair`,
        run: () => paymentOf([{
            coin: McpCoin.sats,
            chain: McpChain.base,
            amount: 21,
            credits: 20,
            payTo: `0x1111111111111111111111111111111111111111`,
        }]),
    });
    checkThrows({
        label: `config rejects missing payTo`,
        run: () => paymentOf([{
            coin: McpCoin.usdc,
            chain: McpChain.base,
            amount: 0.05,
            credits: 20,
        }]),
    });
    checkThrows({
        label: `config rejects bad payTo`,
        run: () => paymentOf([{
            coin: McpCoin.usdc,
            chain: McpChain.base,
            amount: 0.05,
            credits: 20,
            payTo: `nope`,
        }]),
    });
    checkThrows({
        label: `config rejects empty payTo array`,
        run: () => paymentOf([{
            coin: McpCoin.usdc,
            chain: McpChain.base,
            amount: 0.05,
            credits: 20,
            payTo: [],
        }]),
    });
    checkThrows({
        label: `config rejects bad payTo array`,
        run: () => paymentOf([{
            coin: McpCoin.usdc,
            chain: McpChain.base,
            amount: 0.05,
            credits: 20,
            payTo: [
                `0x1111111111111111111111111111111111111111`,
                `nope`,
            ],
        }]),
    });

    const evm = paymentOf([
        {
            coin: McpCoin.sats,
            chain: McpChain.lightning,
            amount: 21,
            credits: 20,
        },
        {
            coin: McpCoin.usdc,
            chain: McpChain.base,
            amount: 0.05,
            credits: 20,
            payTo: `0x1111111111111111111111111111111111111111`,
        },
        {
            coin: McpCoin.usdc,
            chain: McpChain.polygon,
            amount: 0.05,
            credits: 18,
            payTo: `0x1111111111111111111111111111111111111111`,
        },
    ]);
    check({
        label: `config resolves payment rails`,
        ok: evm.payment?.lightning?.sats === 21
            && evm.payment?.lightning?.credits === 20
            && evm.payment?.evm?.rows.length === 2
            && evm.payment?.evm?.rows[1]?.network === `eip155:137`
            && evm.payment?.evm?.rows[1]?.credits === 18
            && evm.payment?.evm?.facilitator.rpc?.[`eip155:8453`]?.[0]
                === `http://127.0.0.1:8545`,
        detail: JSON.stringify(evm.payment),
    });
    checkThrows({
        label: `config requires facilitator rpc`,
        run: () => configResolve({
            config: fixtureConfig({
                storageDir,
                payment: [{
                    coin: McpCoin.usdc,
                    chain: McpChain.base,
                    amount: 0.05,
                    credits: 20,
                    payTo: `0x1111111111111111111111111111111111111111`,
                }],
            }),
        }),
    });
    checkThrows({
        label: `config rejects missing network rpc`,
        run: () => configResolve({
            config: fixtureConfig({
                storageDir,
                facilitator: { rpc: {} },
                payment: [{
                    coin: McpCoin.usdc,
                    chain: McpChain.base,
                    amount: 0.05,
                    credits: 20,
                    payTo: `0x1111111111111111111111111111111111111111`,
                }],
            }),
        }),
    });

    const
        lightningRow = {
            coin: McpCoin.sats,
            chain: McpChain.lightning,
            amount: 21,
            credits: 20,
        },
        evmRow = {
            coin: McpCoin.usdc,
            chain: McpChain.base,
            amount: 0.05,
            credits: 20,
            payTo: `0x1111111111111111111111111111111111111111`,
        },
        mixedNoRpc = configResolve({
            config: fixtureConfig({
                storageDir,
                facilitator: { rpc: {} },
                payment: [lightningRow, evmRow],
            }),
        }),
        mixedNoPayTo = configResolve({
            config: fixtureConfig({
                storageDir,
                facilitator: fixtureFacilitatorConfig({
                    rpcUrl: `http://127.0.0.1:8545`,
                }),
                payment: [lightningRow, {
                    coin: McpCoin.usdc,
                    chain: McpChain.base,
                    amount: 0.05,
                    credits: 20,
                }],
            }),
        });
    check({
        label: `config isolates lightning from evm errors`,
        ok: mixedNoRpc.payment?.lightning?.sats === 21
            && !mixedNoRpc.payment?.evm
            && mixedNoPayTo.payment?.lightning?.sats === 21
            && !mixedNoPayTo.payment?.evm,
        detail: JSON.stringify({
            mixedNoRpc: mixedNoRpc.payment,
            mixedNoPayTo: mixedNoPayTo.payment,
        }),
    });
    checkThrows({
        label: `config rejects bad relayer key`,
        run: () => configResolve({
            config: fixtureConfig({
                storageDir,
                facilitator: {
                    rpc: { [`eip155:8453`]: `http://127.0.0.1:8545` },
                    relayerKey: `bad`,
                },
                payment: [{
                    coin: McpCoin.usdc,
                    chain: McpChain.base,
                    amount: 0.05,
                    credits: 20,
                    payTo: `0x1111111111111111111111111111111111111111`,
                }],
            }),
        }),
    });

    const evmOnly = paymentOf([{
        coin: McpCoin.usdc,
        chain: McpChain.base,
        amount: 0.05,
        credits: 20,
        payTo: `0x1111111111111111111111111111111111111111`,
    }]);
    check({
        label: `config resolves evm only`,
        ok: !evmOnly.payment?.lightning
            && evmOnly.payment?.evm?.rows.length === 1,
        detail: JSON.stringify(evmOnly.payment),
    });

    const
        firstAddress = `0x1111111111111111111111111111111111111111`,
        secondAddress = `0x2222222222222222222222222222222222222222`,
        rotated = paymentOf([{
            coin: McpCoin.usdc,
            chain: McpChain.base,
            amount: 0.05,
            credits: 20,
            payTo: [firstAddress, secondAddress],
        }]);
    check({
        label: `config resolves payTo array`,
        ok: rotated.payment?.evm?.rows[0]?.payTo.length === 2
            && rotated.payment?.evm?.rows[0]?.payTo[0] === firstAddress
            && rotated.payment?.evm?.rows[0]?.payTo[1] === secondAddress,
        detail: JSON.stringify(rotated.payment),
    });
    check({
        label: `config wraps single payTo`,
        ok: evmOnly.payment?.evm?.rows[0]?.payTo.length === 1
            && evmOnly.payment?.evm?.rows[0]?.payTo[0] === firstAddress,
        detail: JSON.stringify(evmOnly.payment),
    });
};

/** Secrets */
const secretsSuite = () => {
    const storageDir = fixtureDir();
    const first = secretsOf({ storageDir });
    const file = join(storageDir, McpFile.secrets);
    const mode = statSync(file).mode & 0o777;

    check({
        label: `secrets generated`,
        ok: /^[0-9a-f]{64}$/.test(first.hmacSecret)
            && /^[0-9a-f]{64}$/.test(first.macaroonRootKey)
            && first.hmacSecret != first.macaroonRootKey,
    });
    check({ label: `secrets mode 0600`, ok: mode == 0o600, detail: `${mode}` });

    const second = secretsOf({ storageDir });
    check({
        label: `secrets stable`,
        ok: second.hmacSecret === first.hmacSecret
            && second.macaroonRootKey === first.macaroonRootKey,
    });

    writeFileSync(file, `{not json`);
    checkThrows({
        label: `corrupt secrets stop startup`,
        run: () => secretsOf({ storageDir }),
    });

    const partialDir = fixtureDir();
    writeFileSync(
        join(partialDir, McpFile.secrets),
        JSON.stringify({ version: 1, hmacSecret: first.hmacSecret }),
    );
    const partial = secretsOf({ storageDir: partialDir });
    check({
        label: `secrets fills missing field`,
        ok: partial.hmacSecret === first.hmacSecret
            && /^[0-9a-f]{64}$/.test(partial.macaroonRootKey),
    });
};

/** Ledger and auth */
const ledgerSuite = () => {
    const
        storageDir = fixtureDir(),
        ledger = ledgerOf({ storageDir }),
        granted = ledger.grant({ credits: 20, name: `credit pack` }),
        key = `${granted?.key || ``}`,
        hmac = `${granted?.hmac || ``}`,
        clientId = ledger.clientIdOfKey({ key }) || ``;

    check({
        label: `grant mints key`,
        ok: !!granted
            && key.startsWith(`mcp_`)
            && granted.credits === 20
            && hmac.length == 64,
    });
    check({
        label: `key resolves client`,
        ok: !!clientId && ledger.hmacOf({ clientId }) === hmac,
    });
    check({
        label: `key hash stored`,
        ok: !readFileSync(
            join(storageDir, McpFile.ledger, `${clientId}.jsonl`),
            `utf8`,
        ).includes(key),
    });

    check({
        label: `charge debits`,
        ok: ledger.charge({ clientId, credits: 2, tool: `paid_lookup` })
            && ledger.balance({ clientId }).balance === 18,
    });
    check({
        label: `overdraft refused`,
        ok: !ledger.charge({ clientId, credits: 100, tool: `paid_lookup` }),
    });
    check({
        label: `refund nets spend`,
        ok: ledger.refund({ clientId, credits: 2, tool: `paid_lookup` })
            && ledger.balance({ clientId }).balance === 20,
    });

    const balance = ledger.balance({ clientId });
    check({
        label: `balance usage`,
        ok: balance.authenticated
            && balance.bought === 20
            && balance.spent === 0
            && balance.calls === 1
            && balance.tools[0]?.calls === 1
            && balance.tools[0]?.spent === 0,
        detail: JSON.stringify(balance),
    });

    const reloaded = ledgerOf({ storageDir });
    check({
        label: `ledger replay`,
        ok: reloaded.balance({ clientId: clientId }).balance === 20
            && reloaded.clientIdOfKey({ key }) === clientId,
    });

    const
        body = {
            ...fixtureToolBody({
                name: `paid_lookup`,
                args: { id: `a` },
                id: 1,
            }),
            key,
        },
        signed = signBody({ body, hmac }),
        secret = secretsOf({ storageDir }).hmacSecret;

    check({
        label: `auth signature valid`,
        ok: authVerify({
            secret,
            body: signed as unknown as McpRpcRequest,
            clientIdOfKey: (value) => ledger.clientIdOfKey({ key: value }),
        }) === clientId,
    });
    check({
        label: `auth signature tampered`,
        ok: !authVerify({
            secret,
            body: { ...signed, id: 2 } as unknown as McpRpcRequest,
            clientIdOfKey: (value) => ledger.clientIdOfKey({ key: value }),
        }),
    });
    check({
        label: `auth unknown key`,
        ok: !authVerify({
            secret,
            body: { ...signed, key: `mcp_nope` } as unknown as McpRpcRequest,
            clientIdOfKey: (value) => ledger.clientIdOfKey({ key: value }),
        }),
    });
    check({
        label: `auth derived hmac`,
        ok: authHmac({ secret, clientId }) === hmac,
    });
};

/** Rpc dispatch */
const rpcSuite = async () => {
    const
        storageDir = fixtureDir(),
        settings = configResolve({ config: fixtureConfig({ storageDir }) }),
        catalog = catalogBuild({ settings }),
        pricing = catalogPricing({ settings }),
        ledger = ledgerOf({ storageDir }),
        stats = new Stats({ storageDir }),
        fake = fixtureClient(),
        deps = { settings, catalog, pricing, ledger, stats,
            node: fixtureNode({ fake }),
            rate: new RateLimiter(),
        },
        ask = ({ body, clientId }: {
            body: McpJsonObject,
            clientId?: string,
        }) => rpcDispatch({
            input: {
                message: body as unknown as McpRpcRequest,
                clientId,
                ips: `1.2.3.4`,
            },
            deps,
        }),
        granted = ledger.grant({ credits: 5, name: `credit pack` }),
        clientId = ledger.clientIdOfKey({ key: `${granted?.key || ``}` }) || ``;

    const initialize = await ask({
        body: { jsonrpc: `2.0`, id: 1, method: `initialize` },
    });
    check({
        label: `initialize reply`,
        ok: initialize?.result?.protocolVersion === `2025-06-18`
            && initialize?.result?.serverInfo?.name === `example`,
    });
    check({
        label: `ping reply`,
        ok: !!(await ask({ body: { jsonrpc: `2.0`, id: 2, method: `ping` } }))
            ?.result,
    });
    check({
        label: `notification empty`,
        ok: (await ask({
            body: { jsonrpc: `2.0`, method: `notifications/initialized` },
        })) === undefined,
    });
    check({
        label: `unknown method`,
        ok: (await ask({
            body: { jsonrpc: `2.0`, id: 3, method: `tools/nope` },
        }))?.error?.code === -32601,
    });
    check({
        label: `unknown tool`,
        ok: (await ask({
            body: fixtureToolBody({ name: `nope`, id: 4 }),
        }))?.error?.code === -32602,
    });

    const tools = (await ask({
        body: { jsonrpc: `2.0`, id: 5, method: `tools/list` },
    }))?.result?.tools || [];
    check({
        label: `tools list adds defaults`,
        ok: tools.length === 6
            && tools.some(tool => tool.name === `get_pricing`)
            && tools.some(tool => tool.name === `get_balance`),
        detail: JSON.stringify(tools.map(tool => tool.name)),
    });
    check({
        label: `paid description suffix`,
        ok: `${tools.find(tool => tool.name === `paid_lookup`)?.description}`
            .endsWith(`Costs 2 credits.`),
    });
    check({
        label: `paid meta`,
        ok: tools.find(tool => tool.name === `paid_lookup`)
            ?._meta?.price.credits === 2
            && tools.find(tool => tool.name === `paid_lookup`)
                ?._meta?.requiresPayment === true,
    });

    const free = await ask({
        body: fixtureToolBody({ name: `free_lookup`, args: { id: `a` }, id: 6 }),
    });
    check({
        label: `free tool keyless`,
        ok: `${free?.result?.content?.[0]?.text}`.includes(`"record":"a"`)
            && !free?.result?._meta,
    });

    const keylessPaid = await ask({
        body: fixtureToolBody({
            name: `paid_lookup`,
            args: { id: `a` },
            id: 7,
        }),
    });
    check({
        label: `paid tool needs key`,
        ok: keylessPaid?.error?.code === -32602,
    });
    check({
        label: `keyless refusal offers top-up`,
        ok: `${keylessPaid?.error?.data?.payment?.qr}`
            .startsWith(`data:image/png;base64,`)
            && `${keylessPaid?.error?.data?.payment?.invoice}`
                .startsWith(`lnbc`)
            && keylessPaid?.error?.data?.payment?.sats === 21
            && keylessPaid?.error?.data?.payment?.credits === 20
            && !!keylessPaid?.error?.data?.payment?.fingerprint,
        detail: `${keylessPaid?.error?.data?.payment?.sats} sats`,
    });
    check({
        label: `invalid args rejected`,
        ok: (await ask({
            body: fixtureToolBody({ name: `paid_lookup`, id: 8 }),
            clientId,
        }))?.error?.code === -32602
            && ledger.balance({ clientId }).balance === 5,
    });

    const paid = await ask({
        body: fixtureToolBody({
            name: `paid_lookup`,
            args: { id: `b` },
            id: 9,
        }),
        clientId,
    });
    check({
        label: `paid tool debits once`,
        ok: !!paid?.result
            && ledger.balance({ clientId }).balance === 3
            && paid.result._meta?.price.credits === 2,
    });

    const thrown = await ask({
        body: fixtureToolBody({ name: `paid_throw`, id: 10 }),
        clientId,
    });
    check({
        label: `throw refunds`,
        ok: thrown?.error?.code === -32603
            && ledger.balance({ clientId }).balance === 3,
    });

    const slow = await ask({
        body: fixtureToolBody({ name: `paid_slow`, id: 11 }),
        clientId,
    });
    check({
        label: `timeout refunds`,
        ok: slow?.error?.message === `tool timed out`
            && ledger.balance({ clientId }).balance === 3,
        detail: JSON.stringify(slow),
    });

    const pricingPayload = await ask({
        body: fixtureToolBody({ name: `get_pricing`, id: 12 }),
    });
    const pricingData = fixtureJson<{
        payment?: {
            coin?: string,
            chain?: string | number,
            amount?: number,
            credits?: number,
        }[],
        tools?: unknown[],
        endpoint?: string,
    }>(pricingPayload?.result?.content?.[0]?.text);
    check({
        label: `get_pricing card`,
        ok: pricingData?.payment?.[0]?.coin === `SATS`
            && pricingData?.payment?.[0]?.amount === 21
            && pricingData?.payment?.[0]?.credits === 20
            && pricingData?.endpoint === `https://mcp.example.com/mcp`
            && pricingData?.tools?.length === 6,
        detail: JSON.stringify(pricingData),
    });

    const anonymous = await ask({
        body: fixtureToolBody({ name: `get_balance`, id: 13 }),
    });
    const own = await ask({
        body: fixtureToolBody({ name: `get_balance`, id: 14 }),
        clientId,
    });
    const anonymousData = fixtureJson<{ authenticated?: boolean }>(
        anonymous?.result?.content?.[0]?.text,
    );
    const ownData = fixtureJson<{
        authenticated?: boolean,
        balance?: number,
        calls?: number,
        last?: string,
        tools?: { name?: string, calls?: number, spent?: number }[],
    }>(own?.result?.content?.[0]?.text);
    check({
        label: `get_balance keyless`,
        ok: anonymousData?.authenticated === false,
    });
    check({
        label: `get_balance own`,
        ok: ownData?.authenticated === true
            && ownData?.balance === 3
            && ownData?.calls === 3
            && !!ownData?.last
            && ownData?.tools?.[0]?.spent === 2,
        detail: JSON.stringify(ownData),
    });
    check({
        label: `get_balance never debits`,
        ok: ledger.balance({ clientId }).balance === 3,
    });

    const drained = await ask({
        body: fixtureToolBody({
            name: `paid_lookup`,
            args: { id: `c` },
            id: 15,
        }),
        clientId,
    });
    const out = await ask({
        body: fixtureToolBody({
            name: `paid_lookup`,
            args: { id: `d` },
            id: 16,
        }),
        clientId,
    });
    check({
        label: `out of credits`,
        ok: !!drained?.result
            && out?.error?.code === -32001
            && out?.error?.data?.e === `no_credits`
            && out?.error?.data?.packs === 1,
        detail: JSON.stringify(out?.error?.message),
    });
    const topUp = out?.error?.data?.payment;
    check({
        label: `drained refusal offers top-up`,
        ok: `${topUp?.qr}`.startsWith(`data:image/png;base64,`)
            && `${topUp?.invoice}`.startsWith(`lnbc`)
            && `${topUp?.poll}`.endsWith(`/account/session`)
            && !!topUp?.code
            && !!topUp?.fingerprint,
        detail: `${topUp?.sats} sats / ${topUp?.credits} credits`,
    });

    const snapshot = stats.snapshot();
    check({
        label: `stats counters`,
        ok: snapshot.calls.free === 4
            && snapshot.calls.failed === 2
            && snapshot.calls.refunded === 2,
        detail: JSON.stringify(snapshot.calls),
    });
};

/** Rate limits */
const rateSuite = () => {
    const rate = new RateLimiter();
    let allowed = 0;
    for (let i = 0; i < 5; i++)
        if (rate.allow({ key: `call:ip`, max: 3, windowMs: 60000 })) allowed++;
    check({
        label: `rate window caps`,
        ok: allowed === 3,
        detail: `${allowed}`,
    });
    check({
        label: `rate window per key`,
        ok: rate.allow({ key: `call:other`, max: 3, windowMs: 60000 }),
    });
};

/** Http surface */
const httpSuite = async () => {
    const
        storageDir = fixtureDir(),
        secrets = secretsOf({ storageDir }),
        seed = new Ledger({ storageDir, hmacSecret: secrets.hmacSecret }),
        granted = seed.grant({ credits: 20, name: `credit pack` }),
        key = `${granted?.key || ``}`,
        clientId = seed.clientIdOfKey({ key }) || ``,
        hmac = `${granted?.hmac || ``}`,
        port = 19423,
        handle = startMcpServer(fixtureConfig({ storageDir, port })),
        base = `http://127.0.0.1:${port}`,
        ready = await waitForPort({ url: `${base}/.well-known/mcp.json` });

    check({
        label: `http listener ready`,
        ok: ready && handle.port === port,
    });
    if (!ready) {
        skipped++;
        return;
    };

    const
        init = await postJson({
            url: `${base}/mcp`,
            body: { jsonrpc: `2.0`, id: 1, method: `initialize` },
        }),
        getMcp = await fetch(`${base}/mcp`),
        putMcp = await fetch(`${base}/mcp`, { method: `PUT` }),
        pricing = await fetch(`${base}/.well-known/mcp_pricing.json`),
        manifest = await fetch(`${base}/.well-known/x402.json`),
        pack = await postJson({ url: `${base}/account/pack`, body: {} });

    check({
        label: `http initialize`,
        ok: init.status === 200 && init.data?.result != undefined,
    });
    check({ label: `http get mcp 404`, ok: getMcp.status === 404 });
    check({ label: `http put mcp 204`, ok: putMcp.status === 204 });
    check({
        label: `http pricing card gone`,
        ok: pricing.status === 404,
    });
    check({
        label: `http manifest no node 503`,
        ok: manifest.status === 503,
    });
    check({
        label: `http pack no node 503`,
        ok: pack.status === 503,
    });

    const
        signedBody = signBody({
            body: {
                ...fixtureToolBody({
                    name: `paid_lookup`,
                    args: { id: `h` },
                    id: 2,
                }),
                key,
            },
            hmac,
        }),
        paid = await postJson({ url: `${base}/mcp`, body: signedBody }),
        reloaded = new Ledger({ storageDir, hmacSecret: secrets.hmacSecret });

    check({
        label: `http signed paid call`,
        ok: paid.status === 200
            && paid.data?.result != undefined
            && reloaded.balance({ clientId }).balance === 18,
        detail: paid.text,
    });

    const
        badBody = signBody({
            body: {
                jsonrpc: `2.0`,
                id: 3,
                method: `tools/call`,
                params: { name: `paid_lookup`, arguments: { id: `x` } },
                key: `mcp_wrong`,
            },
            hmac,
        }),
        bad = await postJson({ url: `${base}/mcp`, body: badBody });
    check({
        label: `http invalid key`,
        ok: bad.status === 200
            && (bad.data?.error as { code?: number })?.code === -32602,
        detail: bad.text,
    });

    const oversized = await postJson({
        url: `${base}/mcp`,
        body: {
            ...fixtureToolBody({ name: `free_lookup`, id: 4 }),
            pad: `x`.repeat(70 * 1024),
        },
    });
    check({
        label: `http body cap`,
        ok: oversized.status === 504,
        detail: `${oversized.status}`,
    });

    const stats = handle.stats();
    check({
        label: `handle stats`,
        ok: stats.calls.paid === 1
            && stats.credits.spent === 2
            && stats.users.count === 1
            && stats.node === undefined,
        detail: JSON.stringify(stats.calls),
    });

    const session = await postJson({
        url: `${base}/account/session`,
        body: { fingerprint: `device` },
    });
    check({
        label: `http session no node 503`,
        ok: session.status === 503,
    });
};

/** Free-only config */
const freeSuite = async () => {
    const
        storageDir = fixtureDir(),
        port = 19424,
        handle = startMcpServer(fixtureConfig({
            storageDir,
            port,
            tools: [{
                name: `free_lookup`,
                description: `Free lookup.`,
                credits: 0,
                run: () => ({ ok: true }),
            }],
        })),
        base = `http://127.0.0.1:${port}`,
        ready = await waitForPort({ url: `${base}/.well-known/mcp.json` });

    if (!ready) {
        skipped++;
        check({ label: `free-only listener`, ok: false });
        return;
    };

    const
        pack = await postJson({ url: `${base}/account/pack`, body: {} }),
        manifest = await fetch(`${base}/.well-known/x402.json`),
        stats = handle.stats();

    check({ label: `free-only pack 404`, ok: pack.status === 404 });
    check({
        label: `free-only manifest 404`,
        ok: manifest.status === 404,
    });
    check({
        label: `free-only node absent`,
        ok: stats.node === undefined && stats.tools.paid === 0,
    });
};

/** Declarative resolver */
const resolveSuite = async () => {
    const
        storageDir = fixtureDir(),
        tool: McpToolDeclaration = {
            name: `echo_tool`,
            description: `Echo tool.`,
            credits: 0,
            inputSchema: {
                type: `object`,
                properties: { id: { type: `string` } },
                required: [`id`],
                additionalProperties: false,
            },
            path: `/echo`,
        },
        config = fixtureConfig({
            storageDir,
            port: 19425,
            tools: [tool],
            resolve: (input) => ({
                path: input.path,
                method: input.method,
                args: input.args,
                tool: input.ctx.tool,
            }),
        }),
        catalog = catalogBuild({ settings: configResolve({ config }) });

    check({
        label: `resolve runner without handler`,
        ok: catalog.runners.has(`echo_tool`),
    });

    startMcpServer(config);

    const
        base = `http://127.0.0.1:19425`,
        ready = await waitForPort({ url: `${base}/.well-known/mcp.json` });

    if (!ready) {
        skipped++;
        check({ label: `resolve listener`, ok: false });
        return;
    };

    const
        call = await postJson({
            url: `${base}/mcp`,
            body: fixtureToolBody({ name: `echo_tool`, args: { id: `a` } }),
        }),
        echoed = fixtureJson<{
            path?: string,
            method?: string,
            args?: { id?: string },
            tool?: string,
        }>(replyText({ data: call.data }));

    check({
        label: `resolve declaration call`,
        ok: call.status === 200
            && echoed?.path === `/echo`
            && echoed?.method === `POST`
            && echoed?.args?.id === `a`
            && echoed?.tool === `echo_tool`,
        detail: call.text,
    });
};

/** Declarative origin fetch */
const originSuite = async () => {
    const
        origin = await fixtureOrigin(),
        storageDir = fixtureDir(),
        config = fixtureConfig({
            storageDir,
            port: 19426,
            origin: origin.url,
            tools: [{
                name: `data_tool`,
                description: `Data tool.`,
                credits: 0,
                inputSchema: {
                    type: `object`,
                    properties: { id: { type: `string` } },
                    required: [`id`],
                    additionalProperties: false,
                },
                path: `/data`,
            }, {
                name: `broken_tool`,
                description: `Broken tool.`,
                credits: 0,
                path: `/fail`,
            }],
        });

    const gateway = startMcpServer(config);

    const
        base = `http://127.0.0.1:19426`,
        ready = await waitForPort({ url: `${base}/.well-known/mcp.json` });

    if (!ready) {
        skipped++;
        check({ label: `origin listener`, ok: false });
        await origin.close();
        return;
    };

    const
        fetched = await postJson({
            url: `${base}/mcp`,
            body: fixtureToolBody({ name: `data_tool`, args: { id: `a` } }),
        }),
        fetchedData = fixtureJson<{
            route?: string,
            method?: string,
            args?: { id?: string },
        }>(replyText({ data: fetched.data })),
        broken = await postJson({
            url: `${base}/mcp`,
            body: fixtureToolBody({ name: `broken_tool` }),
        }),
        brokenError = broken.data?.error as {
            code?: number,
            message?: string,
        } | undefined;

    check({
        label: `origin declaration fetch`,
        ok: fetched.status === 200
            && fetchedData?.route === `data`
            && fetchedData?.method === `POST`
            && fetchedData?.args?.id === `a`,
        detail: fetched.text,
    });
    check({
        label: `origin failure replies`,
        ok: broken.status === 200
            && brokenError?.code === -32603
            && brokenError?.message === `tool failed`,
        detail: broken.text,
    });

    await gateway.close();

    const closedReply = await postJson({
        url: `${base}/mcp`,
        body: fixtureToolBody({ name: `data_tool`, args: { id: `a` } }),
    });
    check({
        label: `close refuses calls`,
        ok: closedReply.status === 504,
        detail: closedReply.text,
    });

    await origin.close();
};

/** Manifest and bearer auth */
const serviceSuite = async () => {
    const
        storageDir = fixtureDir(),
        install: McpInstall = {
            prefix: `EX`,
            topUp: `https://mcp.example.com/account/pack`,
        },
        declaration: McpToolDeclaration = {
            name: `stat_tool`,
            description: `Stat tool.`,
            credits: 0,
            path: `/stats`,
        },
        config = fixtureConfig({
            storageDir,
            port: 19427,
            tools: [...fixtureTools(), declaration],
            install,
            resolve: () => ({ ok: true }),
        }),
        fake = fixtureClient(),
        deps: McpSessionDeps = {
            settings: configResolve({ config }),
            ledger: ledgerOf({ storageDir }),
            stats: new Stats({ storageDir }),
            node: fixtureNode({ fake }),
            rate: new RateLimiter(),
        },
        ask = ({ body }: { body: McpJsonObject }) => {
            const { record, res } = fixtureRes();
            sessionProcess({
                deps,
                req: {
                    headers: {},
                    method: `POST`,
                    body,
                } as never,
                res,
                ips: `6.6.6.6`,
            });
            return record;
        },
        created = ask({ body: { fingerprint: `device-g` } }),
        createdData = fixtureJson<{ code?: string }>(created.text);

    fake.state.paid = true;
    const
        minted = ask({
            body: { fingerprint: `device-g`, c: createdData?.code || `` },
        }),
        topUp = fixtureJson<McpSessionPoll>(minted.text),
        token = `${topUp?.token || ``}`,
        bearer = { authorization: `Bearer ${token}` };

    startMcpServer(config);

    const
        base = `http://127.0.0.1:19427`,
        ready = await waitForPort({ url: `${base}/.well-known/mcp.json` });

    if (!ready) {
        skipped++;
        check({ label: `service listener`, ok: false });
        return;
    };

    const
        manifestRes = await fetch(`${base}/.well-known/mcp.json`),
        manifestData = fixtureJson<McpServiceManifest>(
            await manifestRes.text(),
        ),
        routes = manifestData?.routes,
        paid = await postJson({
            url: `${base}/mcp`,
            headers: bearer,
            body: fixtureToolBody({
                name: `paid_lookup`,
                args: { id: `z` },
                id: 21,
            }),
        }),
        me = await fetch(`${base}/account`, { headers: bearer }),
        meText = await me.text(),
        meData = fixtureJson<McpBalanceData>(meText),
        unknown = await fetch(`${base}/account`, {
            headers: {
                authorization:
                    `Bearer ds_00000000-0000-4000-8000-000000000000`,
            },
        }),
        paidData = paid.data?.result as {
            _meta?: { price?: { credits?: number } },
        } | undefined;

    check({
        label: `service session token`,
        ok: topUp?.status === `paid`
            && token.startsWith(`ds_`)
            && topUp?.key === token
            && `${topUp?.hmac || ``}`.length == 64,
        detail: minted.text,
    });
    check({
        label: `service manifest schema`,
        ok: manifestRes.status === 200
            && manifestData?.schemaVersion === 1
            && manifestData?.endpoint === `https://mcp.example.com/mcp`,
        detail: `${manifestRes.status}`,
    });
    check({
        label: `service manifest routes`,
        ok: Object.keys(routes || {}).length === 5
            && routes?.[McpManifestRoute.mcp]
                === `https://mcp.example.com/mcp`
            && routes?.[McpManifestRoute.account]
                === `https://mcp.example.com/account`
            && routes?.[McpManifestRoute.paymentManifest]
                === `https://mcp.example.com/.well-known/x402.json`
            && routes?.[McpManifestRoute.pack]
                === `https://mcp.example.com/account/pack`
            && routes?.[McpManifestRoute.session]
                === `https://mcp.example.com/account/session`,
        detail: JSON.stringify(routes),
    });
    check({
        label: `service manifest carries pricing`,
        ok: manifestData?.pricing?.service === `example`
            && manifestData?.pricing?.endpoint
                === `https://mcp.example.com/mcp`
            && (manifestData?.pricing?.tools || []).length === 7,
        detail: `${manifestData?.pricing?.tools?.length} rows`,
    });
    check({
        label: `service manifest install`,
        ok: manifestData?.install?.prefix === `EX`
            && manifestData?.install?.topUp === install.topUp,
    });
    check({
        label: `service manifest tools`,
        ok: (manifestData?.tools || []).length === 7
            && (manifestData?.tools || []).some(tool =>
                tool.name === `stat_tool`
            )
            && (manifestData?.tools || []).some(tool =>
                tool.name === `get_pricing`
            )
            && (manifestData?.tools || []).some(tool =>
                tool.name === `get_balance`
            ),
        detail: JSON.stringify(manifestData?.tools?.map(tool => tool.name)),
    });
    check({
        label: `service bearer paid call`,
        ok: paid.status === 200
            && paidData?._meta?.price?.credits === 2,
        detail: paid.text,
    });
    check({
        label: `service me balance`,
        ok: me.status === 200
            && meData?.authenticated === true
            && meData?.balance === 18
            && meData?.spent === 2
            && meData?.calls === 1,
        detail: meText,
    });
    check({
        label: `service me unknown bearer`,
        ok: unknown.status === 401,
        detail: `${unknown.status}`,
    });
};

/** Pack surface */
const packSuite = async () => {
    const
        storageDir = fixtureDir(),
        settings = configResolve({ config: fixtureConfig({ storageDir }) }),
        pricing = catalogPricing({ settings }),
        ledger = ledgerOf({ storageDir }),
        stats = new Stats({ storageDir }),
        fake = fixtureClient(),
        node = fixtureNode({ fake }),
        macaroon = ln402Macaroon({ rootKey: `ab`.repeat(32) }),
        store = ln402Replay({
            file: join(storageDir, McpFile.replay),
            ttl: 7200,
        }),
        deps: McpPackDeps = {
            settings,
            pricing,
            ledger,
            stats,
            node,
            store,
            macaroon,
            rate: new RateLimiter(),
        },
        ask = async ({ headers }: { headers: Record<string, string> }) => {
            const { record, res } = fixtureRes();
            await packProcess({
                deps,
                req: {
                    headers: headers as never,
                    method: `POST`,
                    body: {},
                } as never,
                res,
                ips: `9.9.9.9`,
            });
            return record;
        };

    const challenge = await ask({ headers: {} });
    const required = decodePaymentRequiredHeader(
        challenge.headers[`PAYMENT-REQUIRED`] || ``,
    );
    check({
        label: `pack 402 headers`,
        ok: challenge.status === 402
            && !!challenge.headers[`PAYMENT-REQUIRED`]
            && !!challenge.headers[`WWW-Authenticate`],
    });
    check({
        label: `pack 402 body`,
        ok: (fixtureJson<{ accepts?: unknown[] }>(challenge.text)?.accepts
            ?.length || 0) === 1
            && !!required
            && required.accepts[0]?.network.startsWith(`lnbtc:`)
            && required.accepts[0]?.asset === `BTC`
            && required.resource.url === `${settings.publicUrl}/account/pack`,
        detail: challenge.text,
    });

    const textChallenge = await ask({ headers: { accept: `text/plain` } });
    check({
        label: `pack plain text`,
        ok: textChallenge.status === 402
            && `${textChallenge.headers[`content-type`]}`.includes(`text/plain`)
            && textChallenge.text.includes(`21 sats`),
    });

    const
        accept = required.accepts[0],
        invoice = `${accept.extra?.invoiceId || ``}`,
        preimage = `${fake.state.hashes.get(invoice) || ``}`,
        payload: PaymentPayload = {
            x402Version: 2,
            accepted: accept,
            payload: { preimage },
        },
        header = encodePaymentSignatureHeader(payload),
        paid = await ask({ headers: { 'payment-signature': header } });

    check({
        label: `pack settles once`,
        ok: paid.status === 200
            && !!paid.headers[`PAYMENT-RESPONSE`]
            && (fixtureJson<{ credits?: number }>(paid.text)?.credits || 0) === 20,
        detail: paid.text,
    });

    const replayed = await ask({
        headers: { 'payment-signature': header },
    });
    check({
        label: `pack replay refused`,
        ok: replayed.status === 402
            && replayed.text.includes(`duplicate_settlement`),
        detail: replayed.text,
    });

    check({
        label: `pack grants once`,
        ok: ledger.totals().sold === 20 && ledger.totals().balance === 20,
    });

    const
        second = await ask({ headers: {} }),
        secondRequired = decodePaymentRequiredHeader(
            second.headers[`PAYMENT-REQUIRED`] || ``,
        ),
        secondInvoice = `${secondRequired.accepts[0]?.extra?.invoiceId || ``}`,
        token = macaroon.mint(secondInvoice) || ``,
        l402 = await ask({
            headers: {
                authorization: `L402 ${token}:${fake.state.hashes.get(secondInvoice)}`,
            },
        });

    check({
        label: `pack l402 dialect`,
        ok: l402.status === 200
            && (fixtureJson<{ credits?: number }>(l402.text)?.credits || 0) === 20,
        detail: l402.text,
    });
    check({
        label: `pack two grants`,
        ok: ledger.totals().sold === 40,
    });
};

/** Sessions */
const sessionSuite = () => {
    const
        storageDir = fixtureDir(),
        settings = configResolve({ config: fixtureConfig({ storageDir }) }),
        fake = fixtureClient(),
        node = fixtureNode({ fake }),
        ledger = ledgerOf({ storageDir }),
        stats = new Stats({ storageDir }),
        deps: McpSessionDeps = {
            settings,
            ledger,
            stats,
            node,
            rate: new RateLimiter(),
        },
        ask = ({ body }: { body: McpJsonObject }) => {
            const { record, res } = fixtureRes();
            sessionProcess({
                deps,
                req: {
                    headers: {},
                    method: `POST`,
                    body,
                } as never,
                res,
                ips: `7.7.7.7`,
            });
            return record;
        };

    const
        created = ask({ body: { fingerprint: `device-a` } }),
        createdData = fixtureJson<{
            code?: string,
            invoice?: string,
            expiresAt?: number,
        }>(created.text);
    check({
        label: `session created`,
        ok: created.status === 200
            && /^[0-9a-f]{16}$/.test(`${createdData?.code || ``}`)
            && `${createdData?.invoice || ``}`.startsWith(`lnbc`)
            && (createdData?.expiresAt || 0) > tN(),
        detail: created.text,
    });

    const reused = ask({ body: { fingerprint: `device-a` } });
    check({
        label: `session reused`,
        ok: fixtureJson<{ code?: string }>(reused.text)?.code
            === createdData?.code,
    });

    const pending = ask({
        body: { fingerprint: `device-a`, c: createdData?.code || `` },
    });
    check({
        label: `session pending`,
        ok: JSON.parse(pending.text)?.status === `pending`,
    });

    fake.state.paid = true;
    const
        paid = ask({
            body: { fingerprint: `device-a`, c: createdData?.code || `` },
        }),
        paidData = fixtureJson<McpSessionPoll>(paid.text);
    check({
        label: `session paid`,
        ok: paidData?.status === `paid`
            && paidData.credits === 20
            && `${paidData.key || ``}`.startsWith(`ds_`)
            && !!paidData.hmac,
        detail: paid.text,
    });

    const repeat = ask({
        body: { fingerprint: `device-a`, c: createdData?.code || `` },
    });
    check({
        label: `session repeat same key`,
        ok: fixtureJson<McpSessionPoll>(repeat.text)?.key === paidData?.key,
    });

    const wrong = ask({
        body: { fingerprint: `device-b`, c: createdData?.code || `` },
    });
    check({
        label: `session wrong device`,
        ok: fixtureJson<{ e?: string }>(wrong.text)?.e === `expired`,
    });
    const unknown = ask({
        body: { fingerprint: `device-a`, c: `0000000000000000` },
    });
    check({
        label: `session unknown code`,
        ok: fixtureJson<{ e?: string }>(unknown.text)?.e === `expired`,
    });
    check({
        label: `session grants once`,
        ok: ledger.totals().sold === 20,
    });

    const
        evmOnly = configResolve({
            config: fixtureConfig({
                storageDir,
                facilitator: fixtureFacilitatorConfig({
                    rpcUrl: `http://127.0.0.1:8545`,
                }),
                payment: [{
                    coin: McpCoin.usdc,
                    chain: McpChain.base,
                    amount: 0.05,
                    credits: 20,
                    payTo: `0x1111111111111111111111111111111111111111`,
                }],
            }),
        }),
        { record: refused, res: refusedRes } = fixtureRes();
    sessionProcess({
        deps: { ...deps, settings: evmOnly },
        req: {
            headers: {},
            method: `POST`,
            body: { fingerprint: `device-b` },
        } as never,
        res: refusedRes,
        ips: `7.7.7.8`,
    });
    check({
        label: `session needs lightning`,
        ok: refused.status === 503
            && fixtureJson<{ e?: string }>(refused.text)?.e === `unavailable`,
        detail: refused.text,
    });
};

/** Manifest */
const manifestSuite = async () => {
    const
        storageDir = fixtureDir(),
        settings = configResolve({ config: fixtureConfig({ storageDir }) }),
        pricing = catalogPricing({ settings }),
        fake = fixtureClient(),
        node = fixtureNode({ fake }),
        evmSettings: McpSettings = fixtureSettings({ storageDir }),
        evmOff = new EvmSettler({
            settings: evmSettings,
            store: ln402Replay({ ttl: 60 }),
        }),
        filtered = await new ManifestSource({
            deps: { settings, pricing, node, evm: evmOff },
        }).read();

    check({
        label: `manifest lightning only`,
        ok: !!filtered
            && filtered.resources[0]?.accepts.length === 1
            && filtered.tools.length === 6
            && filtered.x402Version === 2,
        detail: JSON.stringify(filtered),
    });
    check({
        label: `manifest mirrors prices`,
        ok: filtered?.tools.every(tool => pricing.tools.some(entry =>
            entry.name === tool.name && entry.credits == tool.credits
        )) === true,
    });

    const
        base = await fixtureRpc({ network: `eip155:8453` }),
        evmOn = new EvmSettler({
            settings: fixtureSettings({ storageDir, rpcUrl: base.url }),
            store: ln402Replay({ ttl: 60 }),
        }),
        full = await new ManifestSource({
            deps: { settings, pricing, node, evm: evmOn },
        }).read();

    check({
        label: `manifest adds evm accept`,
        ok: full?.resources[0]?.accepts.length === 2
            && full.resources[0].accepts[1]?.network === `eip155:8453`
            && full.resources[0].accepts[1]?.amount === `50000`
            && full.resources[0].accepts[1]?.payTo
                === `0x1111111111111111111111111111111111111111`
            && full.resources[0].accepts[1]?.extra?.name === `USD Coin`
            && full.resources[0].accepts[1]?.extra?.version === `2`,
        detail: JSON.stringify(full?.resources),
    });

    await base.close();
};

/** Evm settlement */
const evmSuite = async () => {
    const
        storageDir = fixtureDir(),
        payTo = `0x1111111111111111111111111111111111111111`,
        amount = `50000`,
        network = `eip155:8453`,
        rpc = await fixtureRpc({ network }),
        evm = new EvmSettler({
            settings: fixtureSettings({ storageDir, rpcUrl: rpc.url }),
            store: ln402Replay({
                file: join(storageDir, McpFile.replay),
                ttl: 7200,
            }),
        }),
        accepts = await evm.accepts(),
        accepted = accepts[0] as PaymentRequirements,
        nonceOf = (value: number): string =>
            `0x${value.toString(16).padStart(64, `0`)}`,
        nowSec = Math.floor(tN() / 1000),
        payloadOf = ({ nonce, to, value, validBefore }: {
            nonce: string,
            to?: string,
            value?: string,
            validBefore?: number,
        }): Promise<string> => fixturePaymentHeader({
            payer: fixturePayer,
            accepted,
            authorization: {
                from: fixturePayer.address,
                to: to || payTo,
                value: value || amount,
                validAfter: 0,
                validBefore: validBefore ?? nowSec + 600,
                nonce,
            },
        });

    check({
        label: `evm accept shape`,
        ok: accepts.length === 1
            && accepts[0]?.scheme === `exact`
            && accepts[0]?.network === network
            && accepts[0]?.asset
                === `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`
            && accepts[0]?.amount === amount
            && accepts[0]?.extra?.credits === 20
            && accepts[0]?.extra?.version === `2`
            && accepts[0]?.maxTimeoutSeconds === 120,
        detail: JSON.stringify(accepts),
    });

    const
        firstHeader = await payloadOf({ nonce: nonceOf(1) }),
        first = await evm.settle({ header: firstHeader });

    check({
        label: `evm settles`,
        ok: first.success
            && first.transaction === rpc.state.transactions[0]
            && !!first.header
            && rpc.state.settle === 1,
        detail: JSON.stringify(first),
    });
    check({
        label: `evm verify before settle`,
        ok: rpc.state.authorizationReads >= 1
            && rpc.state.balanceReads >= 1,
    });

    const replay = await evm.settle({ header: firstHeader });
    check({
        label: `evm replay refused`,
        ok: !replay.success && replay.error === `duplicate_settlement`,
    });

    const
        expired = await evm.settle({
            header: await payloadOf({
                nonce: nonceOf(2),
                validBefore: nowSec - 1,
            }),
        }),
        wrongPayee = await evm.settle({
            header: await payloadOf({
                nonce: nonceOf(3),
                to: `0x3333333333333333333333333333333333333333`,
            }),
        }),
        underpaid = await evm.settle({
            header: await payloadOf({ nonce: nonceOf(4), value: `1` }),
        });
    check({
        label: `evm rejections`,
        ok: !expired.success
            && expired.error === `authorization_expired`
            && wrongPayee.error === `pay_to_mismatch`
            && underpaid.error === `amount_mismatch`
            && rpc.state.settle === 1,
        detail: JSON.stringify({ expired, wrongPayee, underpaid }),
    });
    check({
        label: `evm bad network`,
        ok: !(await evm.settle({
            header: encodePaymentSignatureHeader({
                x402Version: 2,
                accepted: {
                    ...accepts[0],
                    network: `eip155:1`,
                } as PaymentRequirements,
                payload: { signature: `0xsig` },
            }),
        })).success,
    });

    await rpc.close();

    const
        down = new EvmSettler({
            settings: fixtureSettings({
                storageDir,
                rpcUrl: `http://127.0.0.1:1`,
            }),
            store: ln402Replay({ ttl: 60 }),
        }),
        downAccepts = await down.accepts();

    check({ label: `evm accepts offline`, ok: downAccepts.length === 1 });

    const downHeader = await payloadOf({ nonce: nonceOf(5) });
    let downThrew = false;
    try {
        await down.settle({ header: downHeader });
    } catch {
        downThrew = true;
    };
    check({ label: `evm down throws`, ok: downThrew });
};

/** Evm payTo rotation */
const evmRotationSuite = async () => {
    const
        storageDir = fixtureDir(),
        firstAddress = `0x1111111111111111111111111111111111111111`,
        secondAddress = `0x2222222222222222222222222222222222222222`,
        amount = `50000`,
        network = `eip155:8453`,
        rpc = await fixtureRpc({ network }),
        settings = configResolve({
            config: fixtureConfig({
                storageDir,
                facilitator: fixtureFacilitatorConfig({ rpcUrl: rpc.url }),
                payment: [{
                    coin: McpCoin.usdc,
                    chain: McpChain.base,
                    amount: 0.05,
                    credits: 20,
                    payTo: [firstAddress, secondAddress],
                }],
            }),
        }),
        evm = new EvmSettler({
            settings,
            store: ln402Replay({
                file: join(storageDir, McpFile.replay),
                ttl: 7200,
            }),
        }),
        firstAccept = (await evm.accepts())[0],
        secondAccept = (await evm.accepts())[0],
        thirdAccept = (await evm.accepts())[0];

    check({
        label: `evm rotates payTo`,
        ok: firstAccept?.payTo === firstAddress
            && secondAccept?.payTo === secondAddress
            && thirdAccept?.payTo === firstAddress,
        detail: JSON.stringify([firstAccept, secondAccept, thirdAccept]),
    });

    const
        nonceOf = (value: number): string =>
            `0x${value.toString(16).padStart(64, `0`)}`,
        validBefore = Math.floor(tN() / 1000) + 600,
        payloadOf = ({ nonce, to, accepted }: {
            nonce: string,
            to: string,
            accepted: PaymentRequirements,
        }): Promise<string> => fixturePaymentHeader({
            payer: fixturePayer,
            accepted,
            authorization: {
                from: fixturePayer.address,
                to,
                value: amount,
                validAfter: 0,
                validBefore,
                nonce,
            },
        }),
        paidFirst = await evm.settle({
            header: await payloadOf({
                nonce: nonceOf(1),
                to: firstAddress,
                accepted: firstAccept as PaymentRequirements,
            }),
        }),
        paidSecond = await evm.settle({
            header: await payloadOf({
                nonce: nonceOf(2),
                to: secondAddress,
                accepted: secondAccept as PaymentRequirements,
            }),
        }),
        paidUnknown = await evm.settle({
            header: await payloadOf({
                nonce: nonceOf(3),
                to: `0x3333333333333333333333333333333333333333`,
                accepted: secondAccept as PaymentRequirements,
            }),
        });

    check({
        label: `evm settles each payTo`,
        ok: paidFirst.success
            && paidSecond.success
            && rpc.state.settle === 2,
        detail: JSON.stringify({ paidFirst, paidSecond }),
    });
    check({
        label: `evm rejects unknown payTo`,
        ok: !paidUnknown.success
            && paidUnknown.error === `pay_to_mismatch`
            && rpc.state.settle === 2,
        detail: JSON.stringify(paidUnknown),
    });

    await rpc.close();
};

/** Evm local validation */
const evmValidationSuite = async () => {
    const
        storageDir = fixtureDir(),
        payTo = `0x1111111111111111111111111111111111111111`,
        amount = `50000`,
        network = `eip155:8453`,
        rpc = await fixtureRpc({ network }),
        evm = new EvmSettler({
            settings: fixtureSettings({ storageDir, rpcUrl: rpc.url }),
            store: ln402Replay({ ttl: 60 }),
        }),
        accepts = await evm.accepts(),
        accepted = accepts[0] as PaymentRequirements,
        nonceOf = (value: number): string =>
            `0x${value.toString(16).padStart(64, `0`)}`,
        nowSec = Math.floor(tN() / 1000),
        authorization = {
            from: fixturePayer.address,
            to: payTo,
            value: amount,
            validAfter: 0,
            validBefore: nowSec + 600,
            nonce: nonceOf(1),
        },
        bodyOf = (patch: Record<string, unknown>): Record<string, unknown> => ({
            signature: `0x${`11`.repeat(65)}`,
            authorization: { ...authorization, ...patch },
        }),
        headerOf = ({
            accepted: headerAccepted,
            payload,
            version,
        }: {
            accepted?: PaymentRequirements,
            payload?: Record<string, unknown>,
            version?: number,
        }): string => encodePaymentSignatureHeader({
            x402Version: version ?? 2,
            accepted: headerAccepted || accepted,
            payload: payload || bodyOf({}),
        } as PaymentPayload),
        acceptedPatch = (patch: Record<string, unknown>): PaymentRequirements =>
            ({ ...accepted, ...patch }) as PaymentRequirements,
        errorOf = async (header: string): Promise<string> =>
            (await evm.settle({ header })).error || ``;

    const results = await Promise.all([
        errorOf(encodePaymentSignatureHeader({
            x402Version: 2,
            payload: bodyOf({}),
        } as PaymentPayload)),
        errorOf(encodePaymentSignatureHeader({
            x402Version: 2,
            accepted,
        } as PaymentPayload)),
        errorOf(headerOf({ version: 1 })),
        errorOf(headerOf({
            accepted: acceptedPatch({ scheme: `upto` }),
        })),
        errorOf(headerOf({
            accepted: acceptedPatch({ asset: `0xbad` }),
        })),
        errorOf(headerOf({
            accepted: acceptedPatch({ amount: `1` }),
        })),
        errorOf(headerOf({
            accepted: acceptedPatch({
                payTo: `0x3333333333333333333333333333333333333333`,
            }),
        })),
        errorOf(headerOf({ payload: { signature: `bad`, authorization } })),
        errorOf(headerOf({ payload: { signature: `0xsig` } })),
        errorOf(headerOf({ payload: bodyOf({ from: `bad` }) })),
        errorOf(headerOf({ payload: bodyOf({ nonce: 123 }) })),
        errorOf(headerOf({ payload: bodyOf({ to: `0x333` }) })),
        errorOf(headerOf({
            payload: bodyOf({
                to: `0x3333333333333333333333333333333333333333`,
            }),
        })),
        errorOf(headerOf({ payload: bodyOf({ value: `1` }) })),
        errorOf(headerOf({ payload: bodyOf({ validBefore: nowSec - 1 }) })),
        errorOf(headerOf({
            payload: bodyOf({
                validAfter: nowSec + 600,
                validBefore: nowSec + 1200,
            }),
        })),
        errorOf(headerOf({
            payload: bodyOf({
                validAfter: nowSec + 600,
                validBefore: nowSec,
            }),
        })),
    ]);
    check({
        label: `evm rejects invalid payloads locally`,
        ok: results[0] === `invalid_payload`
            && results[1] === `invalid_payload`
            && results[2] === `invalid_payload`
            && results[3] === `invalid_payload`
            && results[4] === `asset_mismatch`
            && results[5] === `amount_mismatch`
            && results[6] === `pay_to_mismatch`
            && results[7] === `invalid_payload`
            && results[8] === `invalid_payload`
            && results[9] === `invalid_payload`
            && results[10] === `invalid_payload`
            && results[11] === `invalid_payload`
            && results[12] === `pay_to_mismatch`
            && results[13] === `amount_mismatch`
            && results[14] === `authorization_expired`
            && results[15] === `authorization_not_yet_valid`
            && results[16] === `invalid_payload`,
        detail: JSON.stringify(results),
    });
    check({
        label: `evm local rejects skip rpc`,
        ok: rpc.state.authorizationReads === 0
            && rpc.state.settle === 0,
        detail: `${rpc.state.authorizationReads}/${rpc.state.settle}`,
    });

    const
        wrongSigner = await evm.settle({
            header: await fixturePaymentHeader({
                payer: fixturePayer,
                accepted,
                authorization: {
                    ...authorization,
                    from: `0x4444444444444444444444444444444444444444`,
                    nonce: nonceOf(2),
                },
            }),
        });
    rpc.state.used = true;
    const used = await evm.settle({
        header: await fixturePaymentHeader({
            payer: fixturePayer,
            accepted,
            authorization: {
                ...authorization,
                nonce: nonceOf(3),
            },
        }),
    });
    rpc.state.used = false;
    rpc.state.balance = BigInt(1);
    const insufficient = await evm.settle({
        header: await fixturePaymentHeader({
            payer: fixturePayer,
            accepted,
            authorization: {
                ...authorization,
                nonce: nonceOf(4),
            },
        }),
    });
    rpc.state.balance = BigInt(`1000000000000`);
    check({
        label: `evm rpc rejects unavailable funds`,
        ok: !wrongSigner.success
            && wrongSigner.error === `invalid_signature`
            && !used.success
            && used.error === `authorization_used`
            && !insufficient.success
            && insufficient.error === `insufficient_funds`
            && rpc.state.settle === 0,
        detail: JSON.stringify({ wrongSigner, used, insufficient }),
    });

    const
        upperAccepted = acceptedPatch({
            asset: `0x833589FCD6EDB6E08F4C7C32D4F71B54BDA02913`,
            payTo: payTo.toUpperCase().replace(`0X`, `0x`),
        }),
        mixed = await evm.settle({
            header: await fixturePaymentHeader({
                payer: fixturePayer,
                accepted: upperAccepted,
                authorization: {
                    ...authorization,
                    to: payTo.toUpperCase().replace(`0X`, `0x`),
                    nonce: nonceOf(5),
                },
            }),
        });
    check({
        label: `evm accepts case insensitive fields`,
        ok: mixed.success && rpc.state.settle === 1,
        detail: JSON.stringify(mixed),
    });

    await rpc.close();
};

/** Pack with evm accept and down rpc */
const evmPackSuite = async () => {
    const
        storageDir = fixtureDir(),
        network = `eip155:8453`,
        rpc = await fixtureRpc({ network }),
        settings = configResolve({
            config: fixtureConfig({
                storageDir,
                facilitator: fixtureFacilitatorConfig({ rpcUrl: rpc.url }),
                payment: [
                    {
                        coin: McpCoin.sats,
                        chain: McpChain.lightning,
                        amount: 21,
                        credits: 20,
                    },
                    {
                        coin: McpCoin.usdc,
                        chain: McpChain.base,
                        amount: 0.05,
                        credits: 20,
                        payTo: `0x1111111111111111111111111111111111111111`,
                    },
                ],
            }),
        }),
        pricing = catalogPricing({ settings }),
        ledger = ledgerOf({ storageDir }),
        stats = new Stats({ storageDir }),
        fake = fixtureClient(),
        node = fixtureNode({ fake }),
        macaroon = ln402Macaroon({ rootKey: `cd`.repeat(32) }),
        store = ln402Replay({ ttl: 60 }),
        evm = new EvmSettler({ settings, store }),
        deps: McpPackDeps = {
            settings,
            pricing,
            ledger,
            stats,
            node,
            evm,
            store,
            macaroon,
            rate: new RateLimiter(),
        },
        ask = async ({ headers }: { headers: Record<string, string> }) => {
            const { record, res } = fixtureRes();
            await packProcess({
                deps,
                req: {
                    headers: headers as never,
                    method: `POST`,
                    body: {},
                } as never,
                res,
                ips: `8.8.8.8`,
            });
            return record;
        };

    const challenge = await ask({ headers: {} });
    const required = decodePaymentRequiredHeader(
        challenge.headers[`PAYMENT-REQUIRED`] || ``,
    );
    check({
        label: `pack advertises evm`,
        ok: required.accepts.length === 2
            && required.accepts[1]?.network === `eip155:8453`,
        detail: JSON.stringify(required.accepts),
    });
    check({
        label: `pricing lists every rail`,
        ok: pricing.payment.length === 2
            && pricing.payment[1]?.coin === McpCoin.usdc
            && pricing.payment[1]?.amount === 0.05
            && pricing.payment[1]?.credits === 20,
        detail: JSON.stringify(pricing.payment),
    });

    const
        header = await fixturePaymentHeader({
            payer: fixturePayer,
            accepted: required.accepts[1] as PaymentRequirements,
            authorization: {
                from: fixturePayer.address,
                to: `0x1111111111111111111111111111111111111111`,
                value: `50000`,
                validAfter: 0,
                validBefore: Math.floor(tN() / 1000) + 600,
                nonce: `0x${`01`.repeat(32)}`,
            },
        }),
        paid = await ask({ headers: { 'payment-signature': header } });

    check({
        label: `pack evm settles`,
        ok: paid.status === 200
            && !!paid.headers[`PAYMENT-RESPONSE`]
            && (fixtureJson<{ credits?: number }>(paid.text)?.credits || 0) === 20,
        detail: paid.text,
    });
    check({ label: `pack evm grants once`, ok: ledger.totals().sold === 20 });

    const
        evmOnlySettings = configResolve({
            config: fixtureConfig({
                storageDir,
                facilitator: fixtureFacilitatorConfig({ rpcUrl: rpc.url }),
                payment: [{
                    coin: McpCoin.usdc,
                    chain: McpChain.base,
                    amount: 0.05,
                    credits: 18,
                    payTo: `0x1111111111111111111111111111111111111111`,
                }],
            }),
        }),
        evmOnlyDeps: McpPackDeps = {
            ...deps,
            settings: evmOnlySettings,
            pricing: catalogPricing({ settings: evmOnlySettings }),
            evm: new EvmSettler({ settings: evmOnlySettings, store }),
        },
        { record: evmOnlyRecord, res: evmOnlyRes } = fixtureRes();

    await packProcess({
        deps: evmOnlyDeps,
        req: {
            headers: {},
            method: `POST`,
            body: {},
        } as never,
        res: evmOnlyRes,
        ips: `8.8.8.9`,
    });

    const evmOnlyRequired = decodePaymentRequiredHeader(
        evmOnlyRecord.headers[`PAYMENT-REQUIRED`] || ``,
    );
    check({
        label: `pack evm only advert`,
        ok: evmOnlyRecord.status === 402
            && !evmOnlyRecord.headers[`WWW-Authenticate`]
            && evmOnlyRequired.accepts.length === 1
            && evmOnlyRequired.accepts[0]?.extra?.credits === 18,
        detail: JSON.stringify(evmOnlyRequired.accepts),
    });

    await rpc.close();

    const downSettings = fixtureSettings({
        storageDir,
        rpcUrl: `http://127.0.0.1:1`,
    });
    const { record, res } = fixtureRes();
    await packProcess({
        deps: {
            settings: downSettings,
            pricing,
            ledger,
            stats,
            node,
            evm: new EvmSettler({
                settings: downSettings,
                store: ln402Replay({ ttl: 60 }),
            }),
            store,
            macaroon,
            rate: new RateLimiter(),
        },
        req: {
            headers: { 'payment-signature': header } as never,
            method: `POST`,
            body: {},
        } as never,
        res,
        ips: `8.8.8.8`,
    });
    check({
        label: `pack evm down 503`,
        ok: record.status === 503,
        detail: `${record.status} ${record.text}`,
    });
};

/** Managed relayer */
const managedSuite = async () => {
    const
        storageDir = fixtureDir(),
        network = `eip155:8453`,
        contractAddress = `0x9999999999999999999999999999999999999999`,
        payTo = `0x1111111111111111111111111111111111111111`,
        received: McpRelayerSettleRequest[] = [],
        apiKeys: string[] = [],
        server = createServer((
            req: IncomingMessage,
            res: ServerResponse,
        ) => {
            let text = ``;
            req.on(`data`, (chunk: Buffer) => {
                text += chunk.toString();
            });
            req.on(`end`, () => {
                const data = fixtureJson<McpRelayerSettleRequest>(text);
                if (data) received.push(data);
                apiKeys.push(`${req.headers[`x-api-key`] || ``}`);
                res.writeHead(200, { 'content-type': `application/json` });
                res.end(JSON.stringify({
                    ok: 1,
                    transaction: `0xmanaged`,
                    network,
                }));
            });
        }),
        relayerUrl = await new Promise<string>((resolve) => {
            server.listen(0, `127.0.0.1`, () => {
                const address = server.address();
                const port = typeof address == `object` && address
                    ? address.port
                    : 0;
                resolve(`http://127.0.0.1:${port}`);
            });
        }),
        facilitator = {
            relayer: {
                url: relayerUrl,
                apiKey: `secret`,
                contract: { [network]: contractAddress },
            },
        },
        settings = configResolve({
            config: fixtureConfig({
                storageDir,
                facilitator,
                payment: [{
                    coin: McpCoin.usdc,
                    chain: McpChain.base,
                    amount: 0.05,
                    credits: 20,
                    payTo,
                }],
            }),
        }),
        evm = new EvmSettler({
            settings,
            store: ln402Replay({ ttl: 60 }),
        }),
        accept = (await evm.accepts())[0],
        authorization = {
            from: fixturePayer.address,
            to: contractAddress,
            value: `50000`,
            validAfter: 0,
            validBefore: Math.floor(tN() / 1000) + 600,
            nonce: `0x${`02`.repeat(32)}`,
        };
    check({
        label: `managed accept uses settlement contract`,
        ok: accept?.payTo === contractAddress
            && accept?.extra?.payout === payTo
            && accept?.amount === `50000`,
        detail: JSON.stringify(accept),
    });

    const
        wrongTo = await evm.settle({
            header: await fixturePaymentHeader({
                payer: fixturePayer,
                accepted: accept as PaymentRequirements,
                authorization: {
                    ...authorization,
                    to: payTo,
                    nonce: `0x${`03`.repeat(32)}`,
                },
            }),
        }),
        settled = await evm.settle({
            header: await fixturePaymentHeader({
                payer: fixturePayer,
                accepted: accept as PaymentRequirements,
                authorization,
            }),
        });
    check({
        label: `managed rejects direct payTo`,
        ok: !wrongTo.success && wrongTo.error === `pay_to_mismatch`,
        detail: JSON.stringify(wrongTo),
    });
    check({
        label: `managed settles through relayer`,
        ok: settled.success
            && settled.transaction === `0xmanaged`
            && received.length === 1
            && received[0]?.payTo === payTo
            && received[0]?.contract === contractAddress
            && received[0]?.from === fixturePayer.address
            && received[0]?.value === `50000`
            && apiKeys[0] === `secret`,
        detail: JSON.stringify({ settled, received, apiKeys }),
    });
    checkThrows({
        label: `managed config requires contract`,
        run: () => configResolve({
            config: fixtureConfig({
                storageDir,
                facilitator: {
                    relayer: { url: relayerUrl, contract: {} },
                },
                payment: [{
                    coin: McpCoin.usdc,
                    chain: McpChain.base,
                    amount: 0.05,
                    credits: 20,
                    payTo,
                }],
            }),
        }),
    });
    checkThrows({
        label: `managed config rejects both relayers`,
        run: () => configResolve({
            config: fixtureConfig({
                storageDir,
                facilitator: {
                    relayerKey: fixtureRelayerKey,
                    relayer: {
                        url: relayerUrl,
                        contract: { [network]: contractAddress },
                    },
                },
                payment: [{
                    coin: McpCoin.usdc,
                    chain: McpChain.base,
                    amount: 0.05,
                    credits: 20,
                    payTo,
                }],
            }),
        }),
    });

    await new Promise<void>(resolve => server.close(() => resolve()));
};

/** Stats */
const statsSuite = () => {
    const
        storageDir = fixtureDir(),
        settings = configResolve({ config: fixtureConfig({ storageDir }) }),
        catalog = catalogBuild({ settings }),
        ledger = ledgerOf({ storageDir }),
        stats = new Stats({ storageDir }),
        fake = fixtureClient(),
        node = fixtureNode({ fake }),
        granted = ledger.grant({ credits: 10, name: `credit pack` }),
        clientId = ledger.clientIdOfKey({ key: `${granted?.key || ``}` }) || ``;

    ledger.charge({ clientId, credits: 2, tool: `paid_lookup` });
    ledger.refund({ clientId, credits: 2, tool: `paid_lookup` });
    stats.recordFree({ tool: `free_lookup` });
    stats.recordFree({ tool: `get_pricing` });
    stats.recordFailed({ tool: `paid_throw` });
    stats.recordRefund({ tool: `paid_lookup` });
    stats.recordWithdraw({ amountSat: 1000 });

    const view = statsRead({ settings, catalog, ledger, stats, node });
    check({
        label: `stats shape`,
        ok: view.tools.total === 6
            && view.tools.free === 3
            && view.tools.paid === 3
            && view.calls.total === 3
            && view.calls.free === 2
            && view.calls.paid === 1
            && view.calls.failed === 1
            && view.calls.refunded === 1
            && view.credits.sold === 10
            && view.credits.spent === 0
            && view.credits.balance === 10
            && view.users.count === 1
            && view.users.rows[0]?.calls === 1
            && view.withdrawals.count === 1
            && view.withdrawals.totalSat === 1000
            && view.node?.balanceSat === 100000
            && !!view.since
            && !!view.updated,
        detail: JSON.stringify(view),
    });
    check({
        label: `stats tool usage`,
        ok: view.toolsUsage.find(tool => tool.name === `paid_lookup`)
            ?.spent === 0
            && view.toolsUsage.find(tool => tool.name === `paid_lookup`)
                ?.calls === 1
            && view.toolsUsage.find(tool => tool.name === `free_lookup`)
                ?.free === 1,
        detail: JSON.stringify(view.toolsUsage),
    });

    const offline = statsRead({
        settings,
        catalog,
        ledger,
        stats,
        node: fixtureNodeOff(),
    });
    check({ label: `stats node absent`, ok: offline.node === undefined });

    stats.flush();
    const reloaded = statsRead({
        settings,
        catalog,
        ledger,
        stats: new Stats({ storageDir }),
        node: fixtureNodeOff(),
    });
    check({
        label: `stats persist`,
        ok: reloaded.calls.free === 2
            && reloaded.calls.failed === 1
            && reloaded.calls.refunded === 1
            && reloaded.withdrawals.totalSat === 1000,
        detail: JSON.stringify(reloaded.calls),
    });

    const stopped = new Stats({ storageDir });
    stopped.recordFree({ tool: `stop_lookup` });
    stopped.stop();
    const stoppedView = statsRead({
        settings,
        catalog,
        ledger,
        stats: new Stats({ storageDir }),
        node: fixtureNodeOff(),
    });
    check({
        label: `stats stop flushes`,
        ok: stoppedView.calls.free === 3,
        detail: JSON.stringify(stoppedView.calls),
    });
};

/** Withdrawals */
const withdrawSuite = () => {
    const
        storageDir = fixtureDir(),
        fake = fixtureClient(),
        node = fixtureNode({ fake }),
        stats = new Stats({ storageDir }),
        deps: McpWithdrawDeps = {
            storageDir,
            maxTimeSeconds: 60,
            stats,
            node,
        },
        auditFile = join(storageDir, McpFile.withdrawals),
        lockFile = join(storageDir, McpFile.withdrawLock),
        runs = () => existsSync(auditFile)
            ? readFileSync(auditFile, `utf8`)
                .split(`\n`)
                .filter(line => !!line.trim()).length
            : 0,
        notSent = () => fake.state.sent.length === 0;

    check({
        label: `withdraw bad amount`,
        ok: withdrawRun({
            input: { amount: 0, address: `user@wallet.example` },
            deps,
        }).error === McpWithdrawError.invalidAmount
            && withdrawRun({
                input: { amount: 1.5, address: `user@wallet.example` },
                deps,
            }).error === McpWithdrawError.invalidAmount
            && notSent(),
    });
    check({
        label: `withdraw bad address`,
        ok: withdrawRun({
            input: { amount: 100, address: `nope` },
            deps,
        }).error === McpWithdrawError.invalidAddress
            && withdrawRun({
                input: { amount: 100, address: `lnbc210n1pqqqqq` },
                deps,
            }).error === McpWithdrawError.invalidAddress
            && notSent(),
    });
    check({
        label: `withdraw insufficient`,
        ok: withdrawRun({
            input: { amount: 999999, address: `user@wallet.example` },
            deps,
        }).error === McpWithdrawError.insufficient
            && notSent(),
    });
    check({
        label: `withdraw offline`,
        ok: withdrawRun({
            input: { amount: 100, address: `user@wallet.example` },
            deps: { ...deps, node: fixtureNodeOff() },
        }).error === McpWithdrawError.unavailable,
    });

    writeFileSync(lockFile, `999`);
    check({
        label: `withdraw busy lock`,
        ok: withdrawRun({
            input: { amount: 100, address: `user@wallet.example` },
            deps,
        }).error === McpWithdrawError.busy
            && notSent(),
    });
    unlinkSync(lockFile);

    const sent = withdrawRun({
        input: { amount: 1000, address: `user@wallet.example` },
        deps,
    });
    check({
        label: `withdraw lightning address`,
        ok: sent.ok
            && sent.paymentId === `pay_1`
            && !!sent.paymentHash
            && sent.routingFeeSat === 1
            && JSON.stringify(sent).includes(`preimage`) === false
            && !existsSync(lockFile),
        detail: JSON.stringify(sent),
    });

    const onchain = withdrawRun({
        input: {
            amount: 500,
            address: `bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh`,
        },
        deps,
    });
    check({
        label: `withdraw onchain fee rate`,
        ok: onchain.ok
            && (fake.state.sent[1] as { feeRateSatByte?: number })
                ?.feeRateSatByte === 5,
        detail: JSON.stringify(fake.state.sent[1]),
    });

    const audit = readFileSync(auditFile, `utf8`);
    check({
        label: `withdraw audit lines`,
        ok: runs() === 9 && !audit.includes(`2222222222222`),
        detail: `${runs()}`,
    });
    check({
        label: `withdraw counters`,
        ok: stats.snapshot().withdrawals.count === 2
            && stats.snapshot().withdrawals.totalSat === 1500,
    });
};

/** Cli parsing */
const cliSuite = () => {
    const connect = cliParse({ argv: [`example.com`] });
    check({
        label: `cli connect target`,
        ok: connect?.command === `connect`
            && connect.connect.target === `example.com`,
        detail: JSON.stringify(connect),
    });

    const balance = cliParse({ argv: [`example.com`, `--balance`] });
    check({
        label: `cli connect balance flag`,
        ok: balance?.command === `connect`
            && balance.connect.balance === true
            && balance.connect.pricing === false
            && balance.connect.tools === false,
        detail: JSON.stringify(balance),
    });

    const manifest = cliParse({
        argv: [
            `example.com`,
            `--manifest`, `https://example.com/.well-known/mcp.json`,
        ],
    });
    check({
        label: `cli connect manifest url`,
        ok: manifest?.command === `connect`
            && manifest.connect.manifestUrl
                === `https://example.com/.well-known/mcp.json`,
        detail: JSON.stringify(manifest),
    });
};

/** Ship surface */
const shipSuite = () => {
    const
        index = readFileSync(join(__dirname, `../src/index.ts`), `utf8`),
        bin = readFileSync(join(__dirname, `../bin/degreesign-mcp.js`), `utf8`);
    check({
        label: `index exports entry`,
        ok: index.includes(`startMcpServer`)
            && index.includes(`McpChain`)
            && index.includes(`McpCoin`),
    });
    check({
        label: `bin requires build`,
        ok: bin.includes(`dist/node/cli.node.min.js`)
            && bin.startsWith(`#!/usr/bin/env node`),
    });
};

/** Run every suite */
const run = async () => {
    await fixtureInit();
    configSuite();
    secretsSuite();
    ledgerSuite();
    await rpcSuite();
    rateSuite();
    await httpSuite();
    await freeSuite();
    await resolveSuite();
    await originSuite();
    await serviceSuite();
    await packSuite();
    sessionSuite();
    await manifestSuite();
    await evmSuite();
    await evmRotationSuite();
    await evmValidationSuite();
    await evmPackSuite();
    await managedSuite();
    statsSuite();
    withdrawSuite();
    cliSuite();
    shipSuite();

    console.log(`${passed} passed, ${failed} failed, ${skipped} skipped`);
    process.exit(failed || skipped ? 1 : 0);
};

run().catch((e: Error) => {
    console.log(`FAIL harness: ${e?.stack || e}`);
    process.exit(1);
});
