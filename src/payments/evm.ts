import {
    decodePaymentSignatureHeader,
    encodePaymentResponseHeader,
} from '@x402/core/http';
import type { PaymentPayload } from '@x402/core/types';
import { x402Version } from '@x402/core';
import type { LN402Store } from '@coinexams/lightning';
import { tN } from '@degreesign/utils';
import {
    McpAccept,
    McpEvmRow,
    McpEvmSettleRes,
    McpEvmSettler,
    McpNetwork,
    McpScheme,
    McpSettings,
} from '../types';
import { EvmFacilitator } from './facilitator';

const
    /** Challenge lifetime (s) */
    evmTimeoutSeconds = 120,
    /** Evm address shape */
    evmAddressPattern = /^0x[0-9a-fA-F]{40}$/,
    /** Evm bytes32 shape */
    evmNoncePattern = /^0x[0-9a-fA-F]{64}$/,
    /** Evm signature shape */
    evmSignaturePattern = /^0x[0-9a-fA-F]{130}$/,
    /** Decimal integer shape */
    evmAmountPattern = /^\d+$/;

class EvmSettler implements McpEvmSettler {
    private readonly settings: McpSettings;

    private readonly store: LN402Store;

    private readonly facilitator: EvmFacilitator;

    private readonly cursors = new Map<McpNetwork, number>();

    constructor({ settings, store }: {
        settings: McpSettings,
        store: LN402Store,
    }) {
        this.settings = settings;
        this.store = store;
        this.facilitator = new EvmFacilitator({ settings });
    }

    /** Accept for one resolved row */
    private acceptOf({ row, payTo }: {
        row: McpEvmRow,
        payTo: string,
    }): McpAccept {
        const
            contract = this.settings.payment?.evm?.facilitator.relayer
                ?.contract?.[row.network];
        return {
            scheme: McpScheme.exact,
            network: row.network,
            asset: row.asset,
            amount: `${Math.round(row.amount * 10 ** row.decimals)}`,
            payTo: contract || payTo,
            maxTimeoutSeconds: evmTimeoutSeconds,
            extra: {
                name: row.name,
                version: row.version,
                credits: row.credits,
                ...(contract ? { payout: payTo } : {}),
            },
        };
    }

    /** Supported networks */
    private async live(): Promise<McpNetwork[]> {
        const
            supported = await this.facilitator.getSupported(),
            networks: McpNetwork[] = [];
        for (const kind of supported?.kinds || [])
            if (
                kind.x402Version == x402Version
                && kind.scheme == McpScheme.exact
            ) networks.push(kind.network);
        return networks;
    }

    /** Live accepts for a pack */
    async accepts(): Promise<McpAccept[]> {
        const accepts: McpAccept[] = [];
        let networks: McpNetwork[] = [];
        try {
            networks = await this.live();
        } catch {
            return accepts;
        };
        for (const row of this.settings.payment?.evm?.rows || [])
            if (networks.includes(row.network)) {
                const cursor = this.cursors.get(row.network) || 0;
                this.cursors.set(row.network, (cursor + 1) % row.payTo.length);
                accepts.push(this.acceptOf({
                    row,
                    payTo: row.payTo[cursor] || row.payTo[0],
                }));
            };
        return accepts;
    }

    /** Verify then settle a signed accept */
    async settle({ header }: { header: string }): Promise<McpEvmSettleRes> {
        let payload: PaymentPayload;
        try {
            payload = decodePaymentSignatureHeader(header);
        } catch {
            return { success: false, error: `invalid_payload` };
        };

        const
            accepted = payload?.accepted,
            body = payload?.payload,
            signature = body && typeof body == `object`
                && `signature` in body
                ? body.signature
                : undefined;
        if (
            payload?.x402Version != x402Version
            || !accepted
            || typeof accepted != `object`
            || Array.isArray(accepted)
            || typeof accepted.network != `string`
            || !body
            || typeof body != `object`
            || Array.isArray(body)
            || typeof signature != `string`
            || !evmSignaturePattern.test(signature)
        ) return { success: false, error: `invalid_payload` };

        const
            network = accepted.network as McpNetwork,
            row = this.settings.payment?.evm?.rows
                .find(entry => entry.network == network);
        if (!row) return { success: false, error: `unsupported_network` };
        if (accepted.scheme != McpScheme.exact)
            return { success: false, error: `invalid_payload` };
        if (
            typeof accepted.asset != `string`
            || accepted.asset.toLowerCase() != row.asset.toLowerCase()
        ) return { success: false, error: `asset_mismatch` };
        if (typeof accepted.payTo != `string`)
            return { success: false, error: `invalid_payload` };

        const
            acceptedTo = accepted.payTo.toLowerCase(),
            contract = this.settings.payment?.evm?.facilitator.relayer
                ?.contract?.[network],
            extra = accepted.extra && typeof accepted.extra == `object`
                && !Array.isArray(accepted.extra)
                ? accepted.extra
                : {},
            payoutRaw = contract
                ? `payout` in extra
                    ? extra.payout
                    : undefined
                : accepted.payTo,
            payout = typeof payoutRaw == `string` ? payoutRaw : ``,
            payTo = row.payTo.find(address =>
                address.toLowerCase() == payout.toLowerCase()
            );
        if (
            (contract && acceptedTo != contract.toLowerCase())
            || !payTo
        ) return { success: false, error: `pay_to_mismatch` };

        const accept = this.acceptOf({ row, payTo });
        if (
            typeof accepted.amount != `string`
            || !evmAmountPattern.test(accepted.amount)
            || BigInt(accepted.amount) != BigInt(accept.amount)
        ) return { success: false, error: `amount_mismatch` };

        const authorization = body[`authorization`];
        if (
            !authorization
            || typeof authorization != `object`
            || Array.isArray(authorization)
        ) return { success: false, error: `invalid_payload` };
        const
            from = `from` in authorization ? authorization.from : undefined,
            to = `to` in authorization ? authorization.to : undefined,
            value = `value` in authorization
                ? authorization.value
                : undefined,
            validAfterValue = `validAfter` in authorization
                ? authorization.validAfter
                : undefined,
            validBeforeValue = `validBefore` in authorization
                ? authorization.validBefore
                : undefined,
            nonce = `nonce` in authorization
                ? authorization.nonce
                : undefined;
        if (
            typeof from != `string`
            || !evmAddressPattern.test(from)
            || typeof to != `string`
            || !evmAddressPattern.test(to)
            || typeof value != `string`
            || !evmAmountPattern.test(value)
            || typeof nonce != `string`
            || !evmNoncePattern.test(nonce)
            || (
                typeof validAfterValue != `number`
                && typeof validAfterValue != `string`
            )
            || (
                typeof validBeforeValue != `number`
                && typeof validBeforeValue != `string`
            )
        ) return { success: false, error: `invalid_payload` };

        const
            validAfter = typeof validAfterValue == `number`
                ? validAfterValue
                : evmAmountPattern.test(validAfterValue)
                    ? Number(validAfterValue)
                    : NaN,
            validBefore = typeof validBeforeValue == `number`
                ? validBeforeValue
                : evmAmountPattern.test(validBeforeValue)
                    ? Number(validBeforeValue)
                    : NaN;
        if (
            !Number.isSafeInteger(validAfter)
            || validAfter < 0
            || !Number.isSafeInteger(validBefore)
            || validBefore <= validAfter
        ) return { success: false, error: `invalid_payload` };
        if (to.toLowerCase() != accept.payTo.toLowerCase())
            return { success: false, error: `pay_to_mismatch` };
        if (BigInt(value) != BigInt(accept.amount))
            return { success: false, error: `amount_mismatch` };
        const now = Math.floor(tN() / 1000);
        if (validBefore <= now)
            return { success: false, error: `authorization_expired` };
        if (validAfter > now)
            return { success: false, error: `authorization_not_yet_valid` };

        const networks = await this.live();
        if (!networks.includes(network))
            return { success: false, error: `unsupported_network` };

        const verified = await this.facilitator.verify(payload, accept);
        if (!verified?.isValid)
            return {
                success: false,
                error: verified?.invalidReason || `payment_rejected`,
            };

        if (!this.store.claim(`${network}:${nonce}`))
            return { success: false, error: `duplicate_settlement` };

        const settled = await this.facilitator.settle(payload, accept);
        if (!settled?.success)
            return {
                success: false,
                error: settled?.errorReason || `settlement_failed`,
            };

        return {
            success: true,
            credits: row.credits,
            transaction: settled.transaction,
            network: settled.network,
            payer: settled.payer,
            header: encodePaymentResponseHeader(settled),
        };
    }
}

export {
    EvmSettler,
};
