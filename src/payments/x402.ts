import { LN402_VERSION, ln402BuildRequirements } from '@coinexams/lightning';
import { tN } from '@degreesign/utils';
import {
    McpManifestDeps,
    McpX402Accept,
    McpX402Manifest,
} from '../types';
import { packLightningAccept, packUrlOf } from './pack';

const
    /** Manifest cache lifetime (ms) */
    manifestTtlMs = 300000;

class ManifestSource {
    private readonly deps: McpManifestDeps;

    private cache: McpX402Manifest | undefined;

    private cachedAt = 0;

    constructor({ deps }: { deps: McpManifestDeps }) {
        this.deps = deps;
    }

    /** Live payment manifest */
    async read(): Promise<McpX402Manifest | undefined> {
        const now = tN();
        if (this.cache && now - this.cachedAt < manifestTtlMs)
            return this.cache;

        const
            deps = this.deps,
            settings = deps.settings,
            lightning = settings.payment?.lightning,
            node = deps.node.client();
        if (!settings.payment) return;

        try {
            const
                url = packUrlOf({ settings }),
                accepts: McpX402Accept[] = [];

            if (lightning && node) {
                const requirements = ln402BuildRequirements(node, {
                    amountSat: lightning.sats,
                    req: {
                        method: `POST`,
                        url,
                    },
                })?.[0];
                if (requirements?.payTo && requirements?.network)
                    accepts.push(packLightningAccept({
                        requirements,
                        credits: lightning.credits,
                    }));
            };

            const evmAccepts = deps.evm ? await deps.evm.accepts() : [];
            for (const accept of evmAccepts) accepts.push(accept);
            if (!accepts.length) return;

            this.cache = {
                x402Version: LN402_VERSION,
                service: settings.service.name,
                endpoint: deps.pricing.endpoint,
                docs: deps.pricing.docs,
                resources: [{
                    resource: url,
                    description: `${settings.service.name} MCP credit pack`,
                    accepts,
                }],
                tools: deps.pricing.tools,
            };
            this.cachedAt = now;
            return this.cache;
        } catch (e) {
            console.log(`manifest build failed`, e);
        };
    }
}

export {
    ManifestSource,
};
