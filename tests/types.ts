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

/** Rpc request param */
type FixtureRpcParam = string | number | boolean | null | object;

/** Rpc request */
interface FixtureRpcRequest {
    /** Request id */
    id?: string | number,
    /** Method name */
    method?: string,
    /** Method params */
    params?: FixtureRpcParam[],
}

/** Mock rpc state */
interface FixtureRpcState {
    /** Authorization state read count */
    authorizationReads: number,
    /** Balance read count */
    balanceReads: number,
    /** Settle count */
    settle: number,
    /** Authorization used flag */
    used: boolean,
    /** Payer balance */
    balance: bigint,
    /** Settled transaction hashes */
    transactions: string[],
}

/** Mock rpc */
interface FixtureRpc {
    /** Base url */
    url: string,
    /** Mutable state */
    state: FixtureRpcState,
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
    FixtureRpcParam,
    FixtureRpcRequest,
    FixtureNodeState,
    FixtureClient,
    FixtureResRecord,
    FixtureRpcState,
    FixtureRpc,
    FixtureOrigin,
};
