import type { FacilitatorClient } from '@x402/core/http';
import type {
    PaymentPayload,
    PaymentRequirements,
    SettleResponse,
    SupportedResponse,
    VerifyResponse,
} from '@x402/core/types';
import { x402Version } from '@x402/core';
import {
    Contract,
    JsonRpcProvider,
    Signature,
    Wallet,
    isAddress,
    isHexString,
    verifyTypedData,
} from 'ethers';
import type {
    ContractTransactionResponse,
    TypedDataDomain,
    TypedDataField,
} from 'ethers';
import { tN } from '@degreesign/utils';
import {
    McpEvmAuthorizationResult,
    McpEvmRow,
    McpNetwork,
    McpRelayerSettleRequest,
    McpRelayerSettleResponse,
    McpScheme,
    McpSettings,
} from '../types';

const
    /** Default facilitator timeout (ms) */
    defaultFacilitatorTimeoutMs = 15000,
    /** Evm address shape */
    evmAddressPattern = /^0x[0-9a-fA-F]{40}$/,
    /** Decimal integer shape */
    evmAmountPattern = /^\d+$/,
    /** Usdc eip-3009 abi */
    erc3009Abi = [
        `function authorizationState(address authorizer, bytes32 nonce) view returns (bool)`,
        `function balanceOf(address account) view returns (uint256)`,
        `function transferWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, uint8 v, bytes32 r, bytes32 s)`,
    ],
    /** Eip-712 authorization types */
    evmAuthorizationTypes: Record<string, Array<TypedDataField>> = {
        TransferWithAuthorization: [
            { name: `from`, type: `address` },
            { name: `to`, type: `address` },
            { name: `value`, type: `uint256` },
            { name: `validAfter`, type: `uint256` },
            { name: `validBefore`, type: `uint256` },
            { name: `nonce`, type: `bytes32` },
        ],
    };

class EvmFacilitator implements FacilitatorClient {
    private readonly settings: McpSettings;

    private readonly providers = new Map<McpNetwork, JsonRpcProvider>();

    constructor({ settings }: { settings: McpSettings }) {
        this.settings = settings;
    }

    /** Run an rpc call with timeout */
    private async withTimeout<T>({ label, run }: {
        label: string,
        run: () => Promise<T>,
    }): Promise<T> {
        const
            timeoutMs = this.settings.payment?.evm?.facilitator.timeoutMs
                || defaultFacilitatorTimeoutMs;
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            return await Promise.race([
                run(),
                new Promise<never>((resolve, reject) => {
                    timer = setTimeout(
                        () => reject(new Error(`${label} timed out`)),
                        timeoutMs,
                    );
                    timer.unref?.();
                }),
            ]);
        } finally {
            if (timer) clearTimeout(timer);
        };
    }

    /** Chain id of a network */
    private chainIdOf({ network }: { network: McpNetwork }): number {
        const
            parts = network.split(`:`),
            chainId = Number(parts[1]);
        if (
            parts[0] != `eip155`
            || !Number.isInteger(chainId)
            || chainId < 1
        ) throw new Error(`unsupported network ${network}`);
        return chainId;
    }

    /** Resolved row for a network */
    private rowOf({ network }: { network: McpNetwork }): McpEvmRow | undefined {
        return this.settings.payment?.evm?.rows
            .find(entry => entry.network == network);
    }

    /** Working rpc provider for a network */
    private async providerFor({
        network,
    }: {
        network: McpNetwork,
    }): Promise<JsonRpcProvider> {
        const cached = this.providers.get(network);
        if (cached) return cached;
        const
            chainId = this.chainIdOf({ network }),
            urls = this.settings.payment?.evm?.facilitator.rpc?.[network] || [];
        let lastError: Error | undefined;
        for (const url of urls) {
            const provider = new JsonRpcProvider(url, chainId, {
                staticNetwork: true,
                batchMaxCount: 1,
            });
            try {
                const raw = await this.withTimeout({
                    label: `rpc`,
                    run: () => provider.send(`eth_chainId`, []),
                });
                const rpcChainId = Number.parseInt(`${raw}`, 16);
                if (rpcChainId != chainId)
                    throw new Error(`rpc chain ${rpcChainId} does not match ${network}`);
                this.providers.set(network, provider);
                return provider;
            } catch (e) {
                provider.destroy();
                lastError = e instanceof Error ? e : new Error(`${e}`);
            };
        };
        throw lastError || new Error(`no rpc configured for ${network}`);
    }

    /** Eip-712 domain for a row */
    private domainOf({ row }: { row: McpEvmRow }): TypedDataDomain {
        return {
            name: row.name,
            version: row.version,
            chainId: this.chainIdOf({ network: row.network }),
            verifyingContract: row.asset,
        };
    }

    /** Parse an authorization payload */
    private authorizationOf({ payload, requirements }: {
        payload: PaymentPayload,
        requirements: PaymentRequirements,
    }): McpEvmAuthorizationResult {
        const body = payload?.payload;
        if (!body || typeof body != `object` || Array.isArray(body))
            return { error: `invalid_payload` };
        const
            raw = body[`authorization`],
            signature = body[`signature`];
        if (
            !raw
            || typeof raw != `object`
            || Array.isArray(raw)
            || typeof signature != `string`
            || !isHexString(signature, 65)
        ) return { error: `invalid_payload` };
        const
            from = `from` in raw ? raw.from : undefined,
            to = `to` in raw ? raw.to : undefined,
            value = `value` in raw ? raw.value : undefined,
            validAfterValue = `validAfter` in raw ? raw.validAfter : undefined,
            validBeforeValue = `validBefore` in raw ? raw.validBefore : undefined,
            nonce = `nonce` in raw ? raw.nonce : undefined;
        if (
            typeof from != `string`
            || !evmAddressPattern.test(from)
            || typeof to != `string`
            || !isAddress(to)
            || typeof value != `string`
            || !evmAmountPattern.test(value)
            || typeof nonce != `string`
            || !isHexString(nonce, 32)
        ) return { error: `invalid_payload` };
        const
            validAfter = typeof validAfterValue == `number`
                ? validAfterValue
                : typeof validAfterValue == `string`
                    && evmAmountPattern.test(validAfterValue)
                    ? Number(validAfterValue)
                    : NaN,
            validBefore = typeof validBeforeValue == `number`
                ? validBeforeValue
                : typeof validBeforeValue == `string`
                    && evmAmountPattern.test(validBeforeValue)
                    ? Number(validBeforeValue)
                    : NaN;
        if (
            !Number.isSafeInteger(validAfter)
            || validAfter < 0
            || !Number.isSafeInteger(validBefore)
            || validBefore <= validAfter
        ) return { error: `invalid_payload` };
        if (to.toLowerCase() != requirements.payTo.toLowerCase())
            return { error: `pay_to_mismatch` };
        if (BigInt(value) != BigInt(requirements.amount))
            return { error: `amount_mismatch` };
        const now = Math.floor(tN() / 1000);
        if (validBefore <= now)
            return { error: `authorization_expired` };
        if (validAfter > now)
            return { error: `authorization_not_yet_valid` };
        return {
            authorization: {
                from,
                to,
                value,
                validAfter,
                validBefore,
                nonce,
                signature,
            },
        };
    }

    /** Supported networks */
    async getSupported(): Promise<SupportedResponse> {
        const kinds = (this.settings.payment?.evm?.rows || [])
            .map(row => ({
                x402Version,
                scheme: McpScheme.exact,
                network: row.network,
            }));
        return {
            kinds,
            extensions: [],
            signers: {},
        };
    }

    /** Verify a signed accept */
    async verify(
        paymentPayload: PaymentPayload,
        paymentRequirements: PaymentRequirements,
    ): Promise<VerifyResponse> {
        const
            row = this.rowOf({ network: paymentRequirements.network }),
            scheme = paymentRequirements.scheme;
        if (!row) return { isValid: false, invalidReason: `unsupported_network` };
        if (scheme != McpScheme.exact)
            return { isValid: false, invalidReason: `invalid_payload` };
        if (
            `${paymentRequirements.asset || ``}`.toLowerCase()
                != row.asset.toLowerCase()
        ) return { isValid: false, invalidReason: `asset_mismatch` };
        const
            settlementContract = this.settings.payment?.evm?.facilitator
                .relayer?.contract?.[row.network],
            payTo = `${paymentRequirements.payTo || ``}`.toLowerCase(),
            payout = paymentRequirements.extra?.[`payout`];
        if (settlementContract) {
            if (payTo != settlementContract.toLowerCase())
                return { isValid: false, invalidReason: `pay_to_mismatch` };
            if (
                typeof payout != `string`
                || !row.payTo.some(address =>
                    address.toLowerCase() == payout.toLowerCase()
                )
            ) return { isValid: false, invalidReason: `invalid_payload` };
        } else if (!row.payTo.some(address =>
            address.toLowerCase() == payTo
        )) return { isValid: false, invalidReason: `pay_to_mismatch` };
        const parsed = this.authorizationOf({
            payload: paymentPayload,
            requirements: paymentRequirements,
        });
        if (!parsed.authorization)
            return {
                isValid: false,
                invalidReason: parsed.error || `invalid_payload`,
            };
        const auth = parsed.authorization;
        let signer: string;
        try {
            signer = verifyTypedData(
                this.domainOf({ row }),
                evmAuthorizationTypes,
                {
                    from: auth.from,
                    to: auth.to,
                    value: BigInt(auth.value),
                    validAfter: auth.validAfter,
                    validBefore: auth.validBefore,
                    nonce: auth.nonce,
                },
                auth.signature,
            );
        } catch {
            return { isValid: false, invalidReason: `invalid_signature` };
        };
        if (signer.toLowerCase() != auth.from.toLowerCase())
            return { isValid: false, invalidReason: `invalid_signature` };
        const rpcUrls = this.settings.payment?.evm?.facilitator
            .rpc?.[row.network] || [];
        if (!rpcUrls.length) {
            if (!this.settings.payment?.evm?.facilitator.relayer)
                return { isValid: false, invalidReason: `rpc_unavailable` };
            return { isValid: true, payer: auth.from };
        };

        const
            provider = await this.providerFor({ network: row.network }),
            contract = new Contract(row.asset, erc3009Abi, provider),
            used = await this.withTimeout({
                label: `authorization`,
                run: async () => Boolean(
                    await contract.authorizationState(auth.from, auth.nonce)
                ),
            });
        if (used) return { isValid: false, invalidReason: `authorization_used` };
        const balance = await this.withTimeout({
            label: `balance`,
            run: async () => BigInt(await contract.balanceOf(auth.from)),
        });
        if (balance < BigInt(auth.value))
            return { isValid: false, invalidReason: `insufficient_funds` };
        return { isValid: true, payer: auth.from };
    }

    /** Settle a signed accept */
    async settle(
        paymentPayload: PaymentPayload,
        paymentRequirements: PaymentRequirements,
    ): Promise<SettleResponse> {
        const
            network = paymentRequirements.network as McpNetwork,
            row = this.rowOf({ network });
        if (
            !row
            || `${paymentRequirements.asset || ``}`.toLowerCase()
                != row.asset.toLowerCase()
        ) return {
            success: false,
            errorReason: `unsupported_network`,
            transaction: ``,
            network,
        };
        const parsed = this.authorizationOf({
            payload: paymentPayload,
            requirements: paymentRequirements,
        });
        if (!parsed.authorization)
            return {
                success: false,
                errorReason: parsed.error || `invalid_payload`,
                transaction: ``,
                network,
            };
        const
            relayer = this.settings.payment?.evm?.facilitator.relayer,
            relayerKey = this.settings.payment?.evm?.facilitator.relayerKey,
            payoutRaw = paymentRequirements.extra?.[`payout`],
            payout = typeof payoutRaw == `string` ? payoutRaw : ``;
        if (relayer) {
            const contract = relayer.contract?.[network];
            if (
                !contract
                || `${paymentRequirements.payTo || ``}`.toLowerCase()
                    != contract.toLowerCase()
                || !row.payTo.some(address =>
                    address.toLowerCase() == payout.toLowerCase()
                )
            ) return {
                success: false,
                errorReason: `pay_to_mismatch`,
                transaction: ``,
                network,
            };
            const
                auth = parsed.authorization,
                request: McpRelayerSettleRequest = {
                    network,
                    contract,
                    from: auth.from,
                    payTo: payout,
                    value: auth.value,
                    validAfter: auth.validAfter,
                    validBefore: auth.validBefore,
                    nonce: auth.nonce,
                    signature: auth.signature,
                },
                headers: Record<string, string> = {
                    'content-type': `application/json`,
                    ...(relayer.apiKey
                        ? { 'x-api-key': relayer.apiKey }
                        : {}),
                };
            try {
                const response = await this.withTimeout({
                    label: `settle`,
                    run: () => fetch(
                        relayer.url.replace(/\/+$/, ``),
                        {
                            method: `POST`,
                            headers,
                            body: JSON.stringify(request),
                        },
                    ),
                });
                if (!response.ok)
                    return {
                        success: false,
                        errorReason: `settlement_failed`,
                        transaction: ``,
                        network,
                    };
                const data = await response.json() as McpRelayerSettleResponse;
                if (data?.error || !data?.transaction)
                    return {
                        success: false,
                        errorReason: data?.error || `settlement_failed`,
                        transaction: ``,
                        network,
                    };
                return {
                    success: true,
                    transaction: data.transaction,
                    network: (data.network || network) as McpNetwork,
                    payer: auth.from,
                };
            } catch {
                return {
                    success: false,
                    errorReason: `settlement_failed`,
                    transaction: ``,
                    network,
                };
            };
        };
        if (!relayerKey)
            return {
                success: false,
                errorReason: `relayer_unavailable`,
                transaction: ``,
                network,
            };
        const
            auth = parsed.authorization,
            signature = Signature.from(auth.signature),
            provider = await this.providerFor({ network }),
            wallet = new Wallet(relayerKey, provider),
            contract = new Contract(row.asset, erc3009Abi, wallet);
        let tx: ContractTransactionResponse;
        try {
            tx = await this.withTimeout({
                label: `settle`,
                run: async () => await contract.transferWithAuthorization(
                    auth.from,
                    auth.to,
                    BigInt(auth.value),
                    auth.validAfter,
                    auth.validBefore,
                    auth.nonce,
                    signature.v,
                    signature.r,
                    signature.s,
                ) as ContractTransactionResponse,
            });
        } catch {
            return {
                success: false,
                errorReason: `settlement_failed`,
                transaction: ``,
                network,
            };
        };
        const receipt = await this.withTimeout({
            label: `receipt`,
            run: async () => await tx.wait(),
        });
        if (!receipt || receipt.status != 1)
            return {
                success: false,
                errorReason: `settlement_failed`,
                transaction: ``,
                network,
            };
        return {
            success: true,
            transaction: receipt.hash || tx.hash,
            network,
            payer: auth.from,
        };
    }
}

export {
    EvmFacilitator,
};