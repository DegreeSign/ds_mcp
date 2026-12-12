import {
    appendFileSync,
    closeSync,
    openSync,
    unlinkSync,
    writeSync,
} from 'node:fs';
import { join } from 'node:path';
import { tN } from '@degreesign/utils';
import {
    McpAddressKind,
    McpFile,
    McpWithdrawAudit,
    McpWithdrawDeps,
    McpWithdrawError,
    McpWithdrawInput,
    McpWithdrawResult,
} from '../types';

const
    /** Lightning address shape */
    lightningPattern = /^[^@\s]+@[^@\s]+\.[^@\s]+$/,
    /** Bolt11 invoice shape */
    bolt11Pattern = /^ln(bc|tb|bcrt)[0-9a-z]+$/i,
    /** Onchain btc address shape */
    onchainPattern = /^(bc1[a-z0-9]{25,87}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/,
    /** Default onchain fee rate */
    defaultFeeRate = 5,
    /** Address route */
    addressKindOf = ({ address }: { address: string }): McpAddressKind => {
        if (bolt11Pattern.test(address)) return McpAddressKind.bolt11;
        if (lightningPattern.test(address)) return McpAddressKind.lightning;
        if (onchainPattern.test(address)) return McpAddressKind.onchain;
        return McpAddressKind.invalid;
    },
    /** Send node funds */
    withdrawRun = ({ input, deps }: {
        input: McpWithdrawInput,
        deps: McpWithdrawDeps,
    }): McpWithdrawResult => {
        const
            amountSat = Number(input?.amount),
            address = `${input?.address || ``}`.trim(),
            /** Audit one attempt */
            finish = (result: McpWithdrawResult): McpWithdrawResult => {
                const audit: McpWithdrawAudit = {
                    t: tN(),
                    amountSat,
                    address,
                    paymentId: result.paymentId,
                    paymentHash: result.paymentHash,
                    routingFeeSat: result.routingFeeSat,
                    error: result.error,
                };
                try {
                    appendFileSync(
                        join(deps.storageDir, McpFile.withdrawals),
                        `${JSON.stringify(audit)}\n`,
                    );
                } catch (e) {
                    console.log(`withdraw audit failed`, e);
                };
                return result;
            };

        if (!Number.isInteger(amountSat) || amountSat <= 0)
            return finish({
                ok: false,
                error: McpWithdrawError.invalidAmount,
                reason: `amount must be whole sats`,
            });

        const kind = addressKindOf({ address });
        if (kind == McpAddressKind.bolt11)
            return finish({
                ok: false,
                error: McpWithdrawError.invalidAddress,
                reason: `bolt11 invoices are not supported yet`,
            });
        if (kind == McpAddressKind.invalid)
            return finish({
                ok: false,
                error: McpWithdrawError.invalidAddress,
                reason: `address is malformed`,
            });

        const node = deps.node.client();
        if (!node)
            return finish({
                ok: false,
                error: McpWithdrawError.unavailable,
            });

        const
            lockFile = join(deps.storageDir, McpFile.withdrawLock);
        let lock: number | undefined;

        try {
            lock = openSync(lockFile, `wx`);
            writeSync(lock, `${process.pid}`);
        } catch (e) {
            return finish({
                ok: false,
                error: (e as NodeJS.ErrnoException)?.code == `EEXIST`
                    ? McpWithdrawError.busy
                    : McpWithdrawError.failed,
                reason: `withdraw lock is held`,
            });
        };

        try {
            const funds = node.fundsBalance();
            if (!funds)
                return finish({
                    ok: false,
                    error: McpWithdrawError.unavailable,
                });
            if (funds.balanceSat < amountSat)
                return finish({
                    ok: false,
                    error: McpWithdrawError.insufficient,
                    reason: `node holds ${funds.balanceSat} sats`,
                });

            const sent = node.fundsWithdraw({
                amountSat,
                address,
                feeRateSatByte: kind == McpAddressKind.onchain
                    ? input?.feeRateSatByte || defaultFeeRate
                    : undefined,
                maxTime: deps.maxTimeSeconds,
            });
            if (!sent)
                return finish({
                    ok: false,
                    error: McpWithdrawError.failed,
                    reason: `node refused the payment`,
                });

            deps.stats.recordWithdraw({ amountSat });
            return finish({
                ok: true,
                amount: amountSat,
                address,
                paymentId: sent.paymentId,
                paymentHash: sent.paymentHash,
                routingFeeSat: sent.routingFeeSat,
            });
        } catch (e) {
            return finish({
                ok: false,
                error: McpWithdrawError.failed,
                reason: `${e}`,
            });
        } finally {
            try {
                if (lock !== undefined) closeSync(lock);
            } catch {
                /** lock already closed */
            };
            try {
                unlinkSync(lockFile);
            } catch {
                /** lock already removed */
            };
        };
    };

export {
    withdrawRun,
};
