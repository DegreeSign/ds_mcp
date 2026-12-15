import type { FacilitatorClient } from '@x402/core/http';
import type { PaymentPayload, PaymentRequirements, SettleResponse, SupportedResponse, VerifyResponse } from '@x402/core/types';
import { McpSettings } from '../types';
declare class EvmFacilitator implements FacilitatorClient {
    private readonly settings;
    private readonly providers;
    constructor({ settings }: {
        settings: McpSettings;
    });
    /** Run an rpc call with timeout */
    private withTimeout;
    /** Chain id of a network */
    private chainIdOf;
    /** Resolved row for a network */
    private rowOf;
    /** Working rpc provider for a network */
    private providerFor;
    /** Eip-712 domain for a row */
    private domainOf;
    /** Parse an authorization payload */
    private authorizationOf;
    /** Supported networks */
    getSupported(): Promise<SupportedResponse>;
    /** Verify a signed accept */
    verify(paymentPayload: PaymentPayload, paymentRequirements: PaymentRequirements): Promise<VerifyResponse>;
    /** Settle a signed accept */
    settle(paymentPayload: PaymentPayload, paymentRequirements: PaymentRequirements): Promise<SettleResponse>;
}
export { EvmFacilitator, };
