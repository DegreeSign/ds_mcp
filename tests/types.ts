import type { Server } from 'node:http';
import type { McpLightningClient } from '../src/types';

/** Fake node state */
interface FixtureNodeState {
    /** Invoice paid flag */
    paid: boolean,
    /** Last invoice id */
    invoiceId: string,
    /** Last invoice preimage */
    preimage: string,
    /** Preimage by invoice id */
    hashes: Map<string, string>,
    /** Node balance in sats */
    balanceSat: number,
    /** Sent payments */
    sent: object[],
}

/** Fake lightning client */
interface FixtureClient {
    /** Sdk client */
    client: McpLightningClient,
    /** Node pubkey */
    nodeId: string,
    /** Mutable state */
    state: FixtureNodeState,
}

/** Capture response */
interface FixtureResRecord {
    /** Written status */
    status: number,
    /** Written headers */
    headers: Record<string, string>,
    /** Written body */
    text: string,
}

/** Mock facilitator state */
interface FixtureFacilitatorState {
    /** Verify count */
    verify: number,
    /** Settle count */
    settle: number,
    /** Force an expired authorisation */
    expired: boolean,
}

/** Mock facilitator */
interface FixtureFacilitator {
    /** Base url */
    url: string,
    /** Mutable state */
    state: FixtureFacilitatorState,
    /** Http server */
    server: Server,
    /** Close the server */
    close: () => Promise<void>,
}

/** Mock data origin */
interface FixtureOrigin {
    /** Base url */
    url: string,
    /** Http server */
    server: Server,
    /** Close the server */
    close: () => Promise<void>,
}

export type {
    FixtureNodeState,
    FixtureClient,
    FixtureResRecord,
    FixtureFacilitatorState,
    FixtureFacilitator,
    FixtureOrigin,
};
