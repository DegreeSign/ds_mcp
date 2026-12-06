import {
    decodePaymentSignatureHeader,
    encodePaymentResponseHeader,
    HTTPFacilitatorClient,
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
import { authHash } from '../core/auth';

const
    /** Challenge lifetime (s) */
    evmTimeoutSeconds = 120,
    /** Supported list retry (ms) */
    evmSupportedRetryMs = 300000;

class EvmSettler implements McpEvmSettler {
    private readonly settings: McpSettings;

    private readonly store: LN402Store;

    private readonly facilitator: HTTPFacilitatorClient;

    private networks: McpNetwork[] | undefined;

    private retryAt = 0;

    constructor({ settings, store }: {
        settings: McpSettings,
        store: LN402Store,
    }) {
        this.settings = settings;
        this.store = store;
        this.facilitator = new HTTPFacilitatorClient({
            url: settings.payment?.evm?.facilitator,
            timeoutMs: settings.payment?.evm?.facilitatorTimeoutMs,
        });
    }

    /** Accept for one resolved row */
    private acceptOf({ row }: { row: McpEvmRow }): McpAccept {
        return {
            scheme: McpScheme.exact,
            network: row.network,
            asset: row.asset,
            amount: `${Math.round(row.amount * 10 ** row.decimals)}`,
            payTo: row.payTo,
            maxTimeoutSeconds: evmTimeoutSeconds,
            extra: {
                name: row.name,
                version: row.version,
                credits: row.credits,
            },
        };
    }

    /** Networks listed by the facilitator */
    private async live(): Promise<McpNetwork[]> {
        if (this.networks) return this.networks;
        if (tN() < this.retryAt)
            throw new Error(`facilitator is cooling down`);
        try {
            const
                supported = await this.facilitator.getSupported(),
                networks: McpNetwork[] = [];
            for (const kind of supported?.kinds || [])
                if (
                    kind.x402Version == x402Version
                    && kind.scheme == McpScheme.exact
                ) networks.push(kind.network);
            this.networks = networks;
            return networks;
        } catch (e) {
            this.retryAt = tN() + evmSupportedRetryMs;
            console.log(`facilitator probe failed`, e);
            throw e;
        };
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
            if (networks.includes(row.network))
                accepts.push(this.acceptOf({ row }));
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
            network = `${payload?.accepted?.network || ``}` as McpNetwork,
            row = this.settings.payment?.evm?.rows
                .find(entry => entry.network == network);
        if (!row) return { success: false, error: `unsupported_network` };

        const accept = this.acceptOf({ row });

        const networks = await this.live();
        if (!networks.includes(network))
            return { success: false, error: `unsupported_network` };

        const verified = await this.facilitator.verify(payload, accept);
        if (!verified?.isValid)
            return {
                success: false,
                error: verified?.invalidReason || `payment_rejected`,
            };

        const
            authorization = payload?.payload?.[`authorization`],
            nonce = authorization
                && typeof authorization == `object`
                && `nonce` in authorization
                && typeof authorization.nonce == `string`
                ? authorization.nonce
                : authHash({ value: header });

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
