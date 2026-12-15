import type { IncomingMessage, ServerResponse } from 'node:http';
import type {
    LN402Macaroon,
    LN402Store,
    startLightning,
} from '@coinexams/lightning';

/** Json scalar value */
type McpJson = McpJsonObject | McpJson[] | string | number | boolean | null;

/** Json object value */
interface McpJsonObject {
    [key: string]: McpJson,
}

/** Tool output value */
type McpToolOutput = McpJson;

/** Lightning client from the sdk */
type McpLightningClient = NonNullable<ReturnType<typeof startLightning>>;

/** Json schema node */
interface McpSchema {
    /** Json type */
    type: string,
    /** Object properties */
    properties?: { [key: string]: McpSchema },
    /** Array items */
    items?: McpSchema,
    /** Required keys */
    required?: string[],
    /** Allowed values */
    enum?: string[],
    /** Smallest number */
    minimum?: number,
    /** Largest number */
    maximum?: number,
    /** Fewest items */
    minItems?: number,
    /** Most items */
    maxItems?: number,
    /** Allow extra keys */
    additionalProperties?: boolean,
    /** Default value */
    default?: string | number | boolean,
}

/** Tool row in a service manifest */
interface McpManifestTool {
    /** Tool name */
    name: string,
    /** Agent facing summary */
    description: string,
    /** Cost in credits */
    credits: number,
    /** Argument schema */
    inputSchema?: McpSchema,
    /** Data route when declared */
    path?: string,
    /** Route method */
    method?: McpHttpMethod,
    /** Paid tool flag */
    requiresPayment?: boolean,
    /** Descriptor meta */
    _meta?: McpJsonObject,
}

/** Settlement networks */
type McpNetwork = `${string}:${string}`;

/** Accepted coins */
enum McpCoin {
    /** Lightning sats */
    sats = `SATS`,
    /** Usd coin */
    usdc = `USDC`,
}

/** Settlement chains */
enum McpChain {
    /** Bitcoin lightning */
    lightning = `lightning`,
    /** Ethereum mainnet */
    ethereum = 1,
    /** Base mainnet */
    base = 8453,
    /** Polygon mainnet */
    polygon = 137,
    /** Arbitrum mainnet */
    arbitrum = 42161,
}

/** Payment schemes */
enum McpScheme {
    /** Direct transfer */
    exact = `exact`,
}

/** Served routes */
enum McpRoute {
    /** Json rpc surface */
    mcp = `/mcp`,
    /** Credit pack */
    pack = `/account/pack`,
    /** Device top-up */
    session = `/account/session`,
    /** Payment manifest */
    manifest = `/.well-known/x402.json`,
    /** Caller account */
    account = `/account`,
    /** Service manifest */
    serviceManifest = `/.well-known/mcp.json`,
}

/** Service manifest route keys */
enum McpManifestRoute {
    /** Json rpc surface */
    mcp = `mcp`,
    /** Caller account */
    account = `account`,
    /** Payment manifest */
    paymentManifest = `paymentManifest`,
    /** Credit pack */
    pack = `pack`,
    /** Device top-up */
    session = `session`,
}

/** Storage file names */
enum McpFile {
    /** Shared secrets */
    secrets = `secrets.json`,
    /** Counter snapshot */
    stats = `stats.json`,
    /** Spent authorisations */
    replay = `replay.json`,
    /** Device sessions */
    sessions = `sessions.json`,
    /** Ledger folder */
    ledger = `ledger`,
    /** Withdrawal lock */
    withdrawLock = `withdraw.lock`,
    /** Withdrawal audit log */
    withdrawals = `withdrawals.jsonl`,
}

/** Request and reply headers */
enum McpHeader {
    /** Signed payment payload */
    paymentSignature = `payment-signature`,
    /** L402 credential */
    authorization = `authorization`,
    /** Settlement receipt */
    paymentResponse = `PAYMENT-RESPONSE`,
    /** Legacy challenge */
    wwwAuthenticate = `WWW-Authenticate`,
    /** X402 challenge */
    paymentRequired = `PAYMENT-REQUIRED`,
    /** Reply body type */
    contentType = `content-type`,
    /** Client accepted types */
    accept = `accept`,
}

/** Reply body types */
enum McpBodyType {
    /** Json reply */
    json = `application/json`,
    /** Plain text reply */
    text = `text/plain; charset=utf-8`,
}

/** Refusal reasons */
enum McpError {
    /** Client input rejected */
    invalid = `invalid_input`,
    /** Session code expired */
    expired = `expired`,
    /** Node or facilitator missing */
    unavailable = `unavailable`,
    /** Too many requests */
    rateLimited = `rate_limited`,
    /** Balance exhausted */
    noCredits = `no_credits`,
    /** Credential missing or unknown */
    unauthorized = `unauthorized`,
}

/** Json rpc methods */
enum McpMethod {
    /** Handshake */
    initialize = `initialize`,
    /** Handshake notification */
    initialized = `notifications/initialized`,
    /** Liveness check */
    ping = `ping`,
    /** Tool descriptors */
    toolsList = `tools/list`,
    /** Tool invocation */
    toolsCall = `tools/call`,
}

/** Json rpc error codes */
enum McpRpcCode {
    /** Unknown method */
    methodNotFound = -32601,
    /** Rejected params */
    invalidParams = -32602,
    /** Handler failed */
    internalError = -32603,
    /** Balance exhausted */
    outOfCredits = -32001,
}

/** Default tool names */
enum McpDefaultTool {
    /** Price card */
    pricing = `get_pricing`,
    /** Caller account */
    balance = `get_balance`,
}

/** Ledger entry tags */
enum McpLedgerTag {
    /** Purchased credit pack */
    pack = `pack`,
}

/** Rate window tags */
enum McpRateTag {
    /** Mcp call guard */
    call = `call`,
    /** Credit pack guard */
    pack = `pack`,
    /** Device session guard */
    session = `session`,
}

/** Device session states */
enum McpSessionStatus {
    /** Invoice not paid yet */
    pending = `pending`,
    /** Key handed out */
    paid = `paid`,
}

/** Withdrawal refusals */
enum McpWithdrawError {
    /** Amount rejected */
    invalidAmount = `invalid_amount`,
    /** Address rejected */
    invalidAddress = `invalid_address`,
    /** Balance too low */
    insufficient = `insufficient_balance`,
    /** Node missing */
    unavailable = `unavailable`,
    /** Lock already held */
    busy = `busy`,
    /** Node refused */
    failed = `failed`,
}

/** Withdrawal route kinds */
enum McpAddressKind {
    /** Lightning address */
    lightning = `lightning`,
    /** Onchain btc address */
    onchain = `onchain`,
    /** Bolt11 invoice */
    bolt11 = `bolt11`,
    /** Unsupported address */
    invalid = `invalid`,
}

/** Cli commands */
enum McpCliCommand {
    /** Connect an agent */
    connect = `connect`,
}

/** Connect command options */
interface McpConnectOptions {
    /** Site domain or url */
    target: string,
    /** Manifest url override */
    manifestUrl?: string,
    /** Show balance only */
    balance?: boolean,
    /** Show prices only */
    pricing?: boolean,
    /** List tools only */
    tools?: boolean,
    /** Drop the stored token */
    forget?: boolean,
}

/** Stored bearer token */
interface McpTokenFile {
    /** File version */
    v: number,
    /** Gateway host */
    host: string,
    /** Bearer token */
    token: string,
}

/** Parsed cli input */
type McpCliInput = {
    /** Agent connector */
    command: McpCliCommand.connect,
    /** Connect options */
    connect: McpConnectOptions,
};

/** Service identity */
interface McpServiceConfig {
    /** Short name */
    name: string,
    /** Display title */
    title?: string,
    /** Agent facing summary */
    description?: string,
    /** Documentation url */
    docs?: string,
    /** Service version */
    version?: string,
}

/** Agent install hints */
interface McpInstall {
    /** Env prefix for agent config */
    prefix: string,
    /** Absolute top-up url */
    topUp: string,
}

/** Service manifest */
interface McpServiceManifest {
    /** Manifest schema version */
    schemaVersion: number,
    /** Service identity */
    service: McpServiceConfig,
    /** Json rpc url */
    endpoint: string,
    /** Route urls */
    routes: { [key in McpManifestRoute]: string },
    /** Agent install hints */
    install?: McpInstall,
    /** Payment offers */
    payment?: McpPricingRow[],
    /** Tool descriptors */
    tools: McpManifestTool[],
    /** Price card */
    pricing: McpPricingData,
}

/** Build time emitted file */
interface McpAsset {
    /** Relative output path */
    path: string,
    /** File content */
    content: string,
}

/** Client setup snippets */
interface McpClientSnippets {
    /** Desktop client config */
    desktop: string,
    /** Cursor client config */
    cursor: string,
    /** Plain http config */
    http: string,
}

/** Manifest builder input */
interface McpManifestInput {
    /** Service identity */
    service: McpServiceConfig,
    /** Public base url */
    publicUrl: string,
    /** Paid service flag */
    paid: boolean,
    /** Tool descriptors */
    tools: McpToolDescriptor[],
    /** Agent install hints */
    install?: McpInstall,
    /** Payment offers */
    payment?: McpPricingRow[],
}

/** Build compiler surface */
interface McpBuildCompiler {
    /** Hook registry */
    hooks: {
        /** Compilation hook */
        thisCompilation: {
            /** Register a handler */
            tap: (
                name: string,
                handler: (compilation: McpBuildCompilation) => void,
            ) => void,
        },
    },
}

/** Build compilation surface */
interface McpBuildCompilation {
    /** Asset report stage */
    PROCESS_ASSETS_STAGE_REPORT: number,
    /** Hook registry */
    hooks: {
        /** Asset stage hook */
        processAssets: {
            /** Register a handler */
            tap: (
                input: { name: string, stage: number },
                handler: () => void,
            ) => void,
        },
    },
    /** Emit one generated asset */
    emitAsset: (name: string, source: object) => void,
}

/** Data route methods */
enum McpHttpMethod {
    /** Read route */
    get = `GET`,
    /** Write route */
    post = `POST`,
}

/** Tool run context */
interface McpToolContext {
    /** Paying client id */
    clientId?: string,
    /** Resolved IP */
    ips: string,
    /** Cancellation signal */
    signal: AbortSignal,
    /** Tool name */
    tool: string,
}

/** Tool run inputs */
interface McpToolRun {
    /** Validated arguments */
    args: McpJsonObject,
    /** Run context */
    ctx: McpToolContext,
}

/** Provider tool */
interface McpToolDefinition {
    /** Tool name */
    name: string,
    /** Agent facing summary */
    description: string,
    /** Cost in credits */
    credits: number,
    /** Argument schema */
    inputSchema?: McpSchema,
    /** Run timeout in ms */
    timeoutMs?: number,
    /** Tool handler */
    run: (input: McpToolRun) => McpToolOutput | Promise<McpToolOutput>,
}

/** Declarative tool */
interface McpToolDeclaration {
    /** Tool name */
    name: string,
    /** Agent facing summary */
    description: string,
    /** Cost in credits */
    credits: number,
    /** Argument schema */
    inputSchema?: McpSchema,
    /** Data route the gateway resolves */
    path?: string,
    /** Route method */
    method?: McpHttpMethod,
    /** Run timeout in ms */
    timeoutMs?: number,
}

/** Any provider tool */
type McpTool = McpToolDefinition | McpToolDeclaration;

/** Tool runner */
type McpToolRunFn = (input: McpToolRun) => Promise<McpToolOutput>;

/** Tool resolve inputs */
interface McpResolveInput {
    /** Tool name */
    name: string,
    /** Data route */
    path: string,
    /** Route method */
    method: McpHttpMethod,
    /** Validated arguments */
    args: McpJsonObject,
    /** Run context */
    ctx: McpToolContext,
}

/** Declarative tool resolver */
type McpResolver =
    (input: McpResolveInput) => Promise<McpToolOutput> | McpToolOutput;

/** Accepted payment rail */
interface McpPaymentRow {
    /** Accepted coin */
    coin: McpCoin,
    /** Settlement chain */
    chain: McpChain,
    /** Payable amount */
    amount: number,
    /** Credits granted */
    credits: number,
    /** Evm receiving address or addresses */
    payTo?: string | string[],
}

/** Public payment row */
interface McpPricingRow {
    /** Accepted coin */
    coin: McpCoin,
    /** Settlement chain */
    chain: McpChain,
    /** Payable amount */
    amount: number,
    /** Credits granted */
    credits: number,
}

/** Request gate hook */
type McpGuard = (input: McpGuardInput) => boolean;

/** Request gate inputs */
interface McpGuardInput {
    /** Resolved IP */
    ips: string,
    /** Incoming request */
    req: McpRequest,
    /** Routed endpoint */
    endPoint: string,
}

/** Limit config */
interface McpLimitsConfig {
    /** Max request body in bytes */
    maxBody?: number,
    /** Max request body in mb */
    maxBodyMB?: number,
    /** Mcp calls per ip per minute */
    callPerMinute?: number,
    /** Pack challenges per ip per hour */
    packPerHour?: number,
    /** Session creates per ip per ten minutes */
    sessionPerTenMinutes?: number,
    /** Session lifetime in minutes */
    sessionMinutes?: number,
    /** Live session cap */
    sessionMax?: number,
    /** Tool timeout in ms */
    toolTimeoutMs?: number,
    /** Lightning retry delay in seconds */
    lightningRetrySeconds?: number,
    /** Withdrawal timeout in seconds */
    withdrawMaxTimeSeconds?: number,
}

/** Server config */
interface McpServerConfig {
    /** Listener port */
    port: number,
    /** Public base url */
    publicUrl: string,
    /** State folder */
    storageDir: string,
    /** Service identity */
    service: McpServiceConfig,
    /** Provider tools */
    tools: McpTool[],
    /** Data route origin */
    origin?: string,
    /** Declarative tool resolver */
    resolve?: McpResolver,
    /** Agent install hints */
    install?: McpInstall,
    /** Accepted payment rails */
    payment?: McpPaymentRow[],
    /** Evm facilitator config */
    facilitator?: McpFacilitatorConfig,
    /** Limit overrides */
    limits?: McpLimitsConfig,
    /** Allowed browser origins */
    allowedOrigins?: string[],
    /** Extra mcp paths */
    aliases?: string[],
    /** Request gate hook */
    guard?: McpGuard,
}

/** Evm relayer config */
interface McpRelayerConfig {
    /** Settlement relayer url */
    url: string,
    /** Optional relayer api key */
    apiKey?: string,
    /** Optional settlement contract overrides */
    contract?: Partial<Record<McpNetwork, string>>,
}

/** Evm facilitator config */
interface McpFacilitatorConfig {
    /** Rpc urls by network */
    rpc?: Partial<Record<McpNetwork, string | string[]>>,
    /** Settlement relayer private key */
    relayerKey?: string,
    /** Managed relayer settings */
    relayer?: McpRelayerConfig,
    /** Rpc timeout in ms */
    timeoutMs?: number,
}

/** Evm facilitator settings */
interface McpFacilitatorSettings {
    /** Rpc urls by network */
    rpc?: Partial<Record<McpNetwork, string[]>>,
    /** Settlement relayer private key */
    relayerKey?: string,
    /** Managed relayer settings */
    relayer?: McpRelayerConfig,
    /** Rpc timeout in ms */
    timeoutMs: number,
}

/** Relayer settle request */
interface McpRelayerSettleRequest {
    /** Settlement network */
    network: McpNetwork,
    /** Settlement contract address */
    contract: string,
    /** Payer address */
    from: string,
    /** Merchant payout address */
    payTo: string,
    /** Atomic amount */
    value: string,
    /** Valid after unix seconds */
    validAfter: number,
    /** Valid before unix seconds */
    validBefore: number,
    /** 32 byte nonce */
    nonce: string,
    /** Eip-712 signature */
    signature: string,
}

/** Relayer settle response */
interface McpRelayerSettleResponse {
    /** Success flag */
    ok?: number,
    /** Transaction hash */
    transaction?: string,
    /** Settled network */
    network?: string,
    /** Failure code */
    error?: string,
}

/** Evm authorization */
interface McpEvmAuthorization {
    /** Payer address */
    from: string,
    /** Payee address */
    to: string,
    /** Atomic amount */
    value: string,
    /** Valid after unix seconds */
    validAfter: number,
    /** Valid before unix seconds */
    validBefore: number,
    /** 32 byte nonce */
    nonce: string,
    /** Eip-712 signature */
    signature: string,
}

/** Evm authorization parse result */
interface McpEvmAuthorizationResult {
    /** Parsed authorization */
    authorization?: McpEvmAuthorization,
    /** Parse error */
    error?: string,
}

/** Project facing site config */
interface McpSiteConfig {
    /** Service identity */
    service: McpServiceConfig,
    /** Public base url */
    publicUrl: string,
    /** Listener port */
    port: number,
    /** State folder */
    storageDir: string,
    /** Provider tools */
    tools: McpTool[],
    /** Accepted payment rails */
    payment?: McpPaymentRow[],
    /** Agent install hints */
    install?: McpInstall,
    /** Evm facilitator config */
    facilitator?: McpFacilitatorConfig,
    /** Limit overrides */
    limits?: McpLimitsConfig,
    /** Allowed browser origins */
    allowedOrigins?: string[],
    /** Extra mcp paths */
    aliases?: string[],
    /** Mount path prefix */
    basePath?: string,
    /** Request gate hook */
    guard?: McpGuard,
    /** Declarative tool resolver */
    resolve?: McpResolver,
}

/** Resolved limits */
interface McpLimits {
    /** Max request body in bytes */
    maxBody: number,
    /** Mcp calls per ip per minute */
    callPerMinute: number,
    /** Pack challenges per ip per hour */
    packPerHour: number,
    /** Session creates per ip per ten minutes */
    sessionPerTenMinutes: number,
    /** Session lifetime in minutes */
    sessionMinutes: number,
    /** Live session cap */
    sessionMax: number,
    /** Tool timeout in ms */
    toolTimeoutMs: number,
    /** Lightning retry delay in ms */
    lightningRetryMs: number,
    /** Withdrawal timeout in seconds */
    withdrawMaxTimeSeconds: number,
}

/** Lightning pack */
interface McpLightningPack {
    /** Pack price in sats */
    sats: number,
    /** Credits granted */
    credits: number,
}

/** Bundled chain row */
interface McpChainRow {
    /** Accepted coin */
    coin: McpCoin,
    /** Chain id */
    chain: McpChain,
    /** Caip-2 network */
    network: McpNetwork,
    /** Token contract */
    asset: string,
    /** Eip-712 domain name */
    name: string,
    /** Eip-712 domain version */
    version: string,
    /** Token decimals */
    decimals: number,
}

/** Resolved evm row */
interface McpEvmRow extends McpChainRow {
    /** Payable amount */
    amount: number,
    /** Credits granted */
    credits: number,
    /** Receiving addresses */
    payTo: string[],
}

/** Resolved evm settings */
interface McpEvmSettings {
    /** Resolved accept rows */
    rows: McpEvmRow[],
    /** Evm facilitator settings */
    facilitator: McpFacilitatorSettings,
}

/** Resolved payment settings */
interface McpPaymentSettings {
    /** Lightning pack */
    lightning?: McpLightningPack,
    /** Evm packs */
    evm?: McpEvmSettings,
}

/** Resolved server settings */
interface McpSettings {
    /** Listener port */
    port: number,
    /** Public base url */
    publicUrl: string,
    /** State folder */
    storageDir: string,
    /** Service identity */
    service: McpServiceConfig,
    /** Provider tools */
    tools: McpTool[],
    /** Data route origin */
    origin?: string,
    /** Declarative tool resolver */
    resolve?: McpResolver,
    /** Agent install hints */
    install?: McpInstall,
    /** Resolved payment settings */
    payment?: McpPaymentSettings,
    /** Resolved limits */
    limits: McpLimits,
    /** Allowed browser origins */
    allowedOrigins?: string[],
    /** Extra mcp paths */
    aliases?: string[],
}

/** Stored secrets */
interface McpSecrets {
    /** File version */
    version: number,
    /** Signature secret */
    hmacSecret: string,
    /** L402 root key */
    macaroonRootKey: string,
}

/** Ledger entry */
interface McpLedgerLine {
    /** Entry time (ms) */
    t: number,
    /** Signed credit delta */
    c: number,
    /** Minted key hash */
    key?: string,
    /** Grant label */
    name?: string,
    /** Tool name */
    tool?: string,
}

/** Tool usage counters */
interface McpToolUsage {
    /** Charge count */
    calls: number,
    /** Net spend */
    spent: number,
}

/** Replayed client state */
interface McpClientState {
    /** Client id */
    clientId: string,
    /** Grant label */
    name?: string,
    /** Current balance */
    balance: number,
    /** Credits bought */
    bought: number,
    /** Credits spent */
    spent: number,
    /** Paid calls */
    calls: number,
    /** Last activity (ms) */
    last: number,
    /** Usage per tool */
    tools: Record<string, McpToolUsage>,
}

/** Minted key pair */
interface McpPackRes {
    /** Credits added */
    credits: number,
    /** Api key */
    key: string,
    /** Api hmac */
    hmac: string,
}

/** Balance tool usage row */
interface McpBalanceToolUsage {
    /** Tool name */
    name: string,
    /** Paid calls */
    calls: number,
    /** Net spend */
    spent: number,
}

/** Balance reply */
interface McpBalanceData {
    /** Key verified flag */
    authenticated: boolean,
    /** Client id */
    clientId?: string,
    /** Grant label */
    name?: string,
    /** Current balance */
    balance: number,
    /** Credits bought */
    bought: number,
    /** Credits spent */
    spent: number,
    /** Paid calls */
    calls: number,
    /** Last activity */
    last?: string,
    /** Usage per tool */
    tools: McpBalanceToolUsage[],
}

/** Price card tool row */
interface McpPricingTool {
    /** Tool name */
    name: string,
    /** Cost in credits */
    credits: number,
}

/** Price card */
interface McpPricingData {
    /** Service name */
    service: string,
    /** Payment offers */
    payment: McpPricingRow[],
    /** Tool prices */
    tools: McpPricingTool[],
    /** Mcp endpoint */
    endpoint: string,
    /** Documentation url */
    docs: string,
}

/** Tool price meta */
interface McpToolPriceMeta {
    /** Credit price */
    price: McpCreditPrice,
    /** Paid tool flag */
    requiresPayment: boolean,
}

/** Single credit price */
interface McpCreditPrice {
    /** Cost in credits */
    credits: number,
}

/** Tool catalog */
interface McpCatalog {
    /** Tool descriptors */
    tools: McpToolDescriptor[],
    /** Tool runners */
    runners: Map<string, McpToolRunFn>,
}

/** Tool descriptor */
interface McpToolDescriptor {
    /** Tool name */
    name: string,
    /** Agent facing summary */
    description: string,
    /** Argument schema */
    inputSchema: McpSchema,
    /** Cost in credits */
    credits: number,
    /** Paid tool flag */
    requiresPayment: boolean,
    /** Data route when declared */
    path?: string,
    /** Route method */
    method?: McpHttpMethod,
    /** Descriptor meta */
    _meta?: McpToolPriceMeta,
}

/** Credit top-up offer */
interface McpTopUp {
    /** Pack price (sats) */
    sats: number,
    /** Credits on payment */
    credits: number,
    /** Bolt11 invoice */
    invoice: string,
    /** Scan-ready qr data uri */
    qr: string,
    /** Session code */
    code: string,
    /** Device fingerprint */
    fingerprint: string,
    /** Invoice expiry (ms) */
    expiresAt: number,
    /** Poll url */
    poll: string,
}

/** Killed args result */
interface McpRefused {
    /** Refusal reason */
    e: McpError,
    /** Packs to buy */
    packs?: number,
    /** Lightning top-up offer */
    payment?: McpTopUp,
}

/** Inbound json rpc message */
interface McpRpcRequest {
    /** Protocol version */
    jsonrpc: string,
    /** Request id */
    id?: string | number,
    /** Method name */
    method: string,
    /** Method params */
    params?: McpJsonObject,
    /** Api key */
    key?: string,
    /** Body signature */
    signature?: string,
}

/** Json rpc error body */
interface McpRpcError {
    /** Error code */
    code: number,
    /** Error message */
    message: string,
    /** Refusal body */
    data?: McpRefused,
}

/** Rpc text item */
interface McpContent {
    /** Content type */
    type: string,
    /** Serialised payload */
    text: string,
}

/** Rpc server identity */
interface McpServerInfo {
    /** Service name */
    name: string,
    /** Service version */
    version: string,
}

/** Success payload */
interface McpRpcResult {
    /** Tool descriptors */
    tools?: McpToolDescriptor[],
    /** Tool output items */
    content?: McpContent[],
    /** Tool price meta */
    _meta?: McpToolPriceMeta,
    /** Protocol version */
    protocolVersion?: string,
    /** Server capabilities */
    capabilities?: {
        /** Tool support */
        tools?: object,
    },
    /** Server identity */
    serverInfo?: McpServerInfo,
}

/** Outbound json rpc message */
interface McpRpcResponse {
    /** Protocol version */
    jsonrpc: string,
    /** Request id */
    id?: string | number,
    /** Success payload */
    result?: McpRpcResult,
    /** Failure payload */
    error?: McpRpcError,
}

/** Tool call params */
interface McpToolCallParams {
    /** Tool name */
    name?: string,
    /** Tool arguments */
    arguments?: McpJsonObject,
}

/** Tool call inputs */
interface McpCallInput {
    /** Url rpc message */
    message: McpRpcRequest,
    /** Paying client id */
    clientId?: string,
    /** Resolved IP */
    ips: string,
}

/** User stats row */
interface McpUserStats {
    /** Client id */
    clientId: string,
    /** Grant label */
    name?: string,
    /** Current balance */
    balance: number,
    /** Credits bought */
    bought: number,
    /** Credits spent */
    spent: number,
    /** Paid calls */
    calls: number,
    /** Last activity */
    last?: string,
}

/** Tool stats row */
interface McpStatsToolUsage {
    /** Tool name */
    name: string,
    /** Total calls */
    calls: number,
    /** Free calls */
    free: number,
    /** Paid calls */
    paid: number,
    /** Net spend */
    spent: number,
}

/** Node funds */
interface McpFundsData {
    /** Node balance in sats */
    balanceSat: number,
    /** Fee credit in sats */
    feeCreditSat: number,
}

/** Stored admin stats */
interface McpStatsStored {
    /** Call counts */
    calls: {
        /** All calls */
        total: number,
        /** Free calls */
        free: number,
        /** Paid calls */
        paid: number,
        /** Failed calls */
        failed: number,
        /** Refunded calls */
        refunded: number,
    },
    /** Credit flow */
    credits: {
        /** Credits bought */
        sold: number,
        /** Credits spent */
        spent: number,
        /** Credits remaining */
        balance: number,
    },
    /** Client rows */
    users: {
        /** Client count */
        count: number,
        /** Client rows */
        rows: McpUserStats[],
    },
    /** Tool usage rows */
    toolsUsage: McpStatsToolUsage[],
    /** Withdrawal flow */
    withdrawals: {
        /** Sent count */
        count: number,
        /** Total sats sent */
        totalSat: number,
        /** Last attempt */
        last?: string,
    },
    /** Node funds */
    node?: McpFundsData,
    /** First record time */
    since: string,
    /** Read time */
    updated: string,
}

/** Admin stats */
interface McpStatsData extends McpStatsStored {
    /** Service identity */
    service: McpServiceConfig,
    /** Public base url */
    publicUrl: string,
    /** Tool counts */
    tools: {
        /** All tools */
        total: number,
        /** Free tools */
        free: number,
        /** Paid tools */
        paid: number,
    },
}

/** Tool counter row */
interface McpStatsToolCounter {
    /** Free calls */
    free: number,
    /** Failed calls */
    failed: number,
    /** Refunded calls */
    refunded: number,
}

/** Persisted counters */
interface McpStatsFile {
    /** First record time (ms) */
    since: number,
    /** Call counters */
    calls: {
        /** Free calls */
        free: number,
        /** Failed calls */
        failed: number,
        /** Refunded calls */
        refunded: number,
    },
    /** Tool counters */
    tools: Record<string, McpStatsToolCounter>,
    /** Withdrawal counters */
    withdrawals: {
        /** Attempt count */
        count: number,
        /** Total sats sent */
        totalSat: number,
        /** Last attempt (ms) */
        last?: number,
    },
}

/** Withdrawal request */
interface McpWithdrawInput {
    /** Amount in whole sats */
    amount: number,
    /** Lightning or onchain address */
    address: string,
    /** Onchain fee rate */
    feeRateSatByte?: number,
}

/** Withdrawal reply */
interface McpWithdrawResult {
    /** Sent flag */
    ok: boolean,
    /** Refusal reason */
    error?: McpWithdrawError,
    /** Refusal detail */
    reason?: string,
    /** Amount in sats */
    amount?: number,
    /** Destination address */
    address?: string,
    /** Node payment id */
    paymentId?: string,
    /** Node payment hash */
    paymentHash?: string,
    /** Routing fee in sats */
    routingFeeSat?: number,
}

/** Withdrawal audit line */
interface McpWithdrawAudit {
    /** Attempt time (ms) */
    t: number,
    /** Amount in sats */
    amountSat: number,
    /** Destination address */
    address: string,
    /** Node payment id */
    paymentId?: string,
    /** Node payment hash */
    paymentHash?: string,
    /** Routing fee in sats */
    routingFeeSat?: number,
    /** Refusal reason */
    error?: string,
}

/** Device session */
interface McpSession {
    /** Fingerprint hash */
    fp: string,
    /** Invoice id */
    invoiceId: string,
    /** Bolt11 invoice */
    invoice: string,
    /** Expiry (ms) */
    expiresAt: number,
    /** Credits on payment */
    credits: number,
    /** Minted api key */
    key?: string,
    /** Minted api hmac */
    hmac?: string,
}

/** Sessions by code */
interface McpSessionObj {
    [code: string]: McpSession,
}

/** Session request body */
interface McpSessionReq {
    /** Client fingerprint */
    fingerprint?: string,
    /** Session code */
    c?: string,
}

/** New session reply */
interface McpSessionCreate {
    /** Session code */
    code: string,
    /** Bolt11 invoice */
    invoice: string,
    /** Expiry (ms) */
    expiresAt: number,
    /** Raw fingerprint when generated */
    fingerprint?: string,
}

/** Session refusal */
interface McpSessionRefused {
    /** Refusal reason */
    e: McpError,
}

/** Opened session result */
type McpSessionOpen = McpSessionCreate | McpSessionRefused;

/** Session poll reply */
interface McpSessionPoll {
    /** Session state */
    status: McpSessionStatus,
    /** Credits on payment */
    credits?: number,
    /** Key on payment */
    key?: string,
    /** Hmac on payment */
    hmac?: string,
    /** Bearer token on payment */
    token?: string,
}

/** Payment accept */
interface McpAccept {
    /** Payment scheme */
    scheme: string,
    /** Settlement network */
    network: McpNetwork,
    /** Settlement asset */
    asset: string,
    /** Amount in atomic units */
    amount: string,
    /** Payee address */
    payTo: string,
    /** Challenge lifetime (s) */
    maxTimeoutSeconds: number,
    /** Transfer hints */
    extra: Record<string, unknown>,
}

/** Payment resource */
interface McpResource {
    /** Resource url */
    url: string,
    /** Resource note */
    description?: string,
    /** Resource type */
    mimeType?: string,
    /** Service name */
    serviceName?: string,
}

/** Payment required advert */
interface McpPaymentRequired {
    /** X402 version */
    x402Version: number,
    /** Refusal reason */
    error?: string,
    /** Paid resource */
    resource: McpResource,
    /** Accepted requirements */
    accepts: McpAccept[],
    /** Extension data */
    extensions?: Record<string, unknown>,
}

/** Manifest accept */
interface McpX402Accept {
    /** Payment scheme */
    scheme: string,
    /** Settlement network */
    network: McpNetwork,
    /** Settlement asset */
    asset: string,
    /** Amount in atomic units */
    amount: string,
    /** Payee address */
    payTo: string,
    /** Challenge lifetime (s) */
    maxTimeoutSeconds: number,
    /** Transfer hints */
    extra: Record<string, unknown>,
}

/** Manifest resource */
interface McpX402Resource {
    /** Resource url */
    resource: string,
    /** Resource note */
    description: string,
    /** Accepted requirements */
    accepts: McpX402Accept[],
}

/** Payment manifest */
interface McpX402Manifest {
    /** X402 version */
    x402Version: number,
    /** Service name */
    service: string,
    /** Mcp endpoint */
    endpoint: string,
    /** Docs url */
    docs: string,
    /** Paid resources */
    resources: McpX402Resource[],
    /** Tool prices */
    tools: McpPricingTool[],
}

/** Request carrying a parsed body */
interface McpRequest extends IncomingMessage {
    /** Parsed body */
    body?: McpJsonObject,
}

/** Route context */
interface McpData {
    /** Resolved IP */
    ips: string,
    /** Incoming request */
    req: McpRequest,
    /** Outgoing response */
    res: ServerResponse<IncomingMessage>,
    /** Parsed body */
    body: McpJsonObject,
}

/** Route reply data */
interface McpReplyBody {
    /** Success flag */
    success?: boolean,
    /** Refused reason */
    e?: McpError,
    /** Error detail */
    error?: string,
}

/** Evm settlement result */
interface McpEvmSettleRes {
    /** Settled flag */
    success: boolean,
    /** Refusal reason */
    error?: string,
    /** Transaction hash */
    transaction?: string,
    /** Settled network */
    network?: string,
    /** Paying address */
    payer?: string,
    /** Credited amount */
    credits?: number,
    /** Encoded receipt header */
    header?: string,
}

/** Server handle */
interface McpServerHandle {
    /** Listener port */
    port: number,
    /** Listener ready */
    ready: Promise<void>,
    /** Refuse new calls */
    close: () => Promise<void>,
    /** Read admin stats */
    stats: () => McpStatsData,
    /** Send node funds */
    withdrawSats: (input: McpWithdrawInput) => McpWithdrawResult,
    /** Service manifest */
    manifest: McpServiceManifest,
    /** Price card */
    pricing: McpPricingData,
}

/** Start inputs */
interface McpStartInput {
    /** Declarative tool resolver */
    resolve?: McpResolver,
    /** Request gate hook */
    guard?: McpGuard,
}

/** Assembled site */
interface McpSite {
    /** Server config */
    config: McpServerConfig,
    /** Service manifest */
    manifest: McpServiceManifest,
    /** Price card */
    pricing: McpPricingData,
    /** Tool descriptors */
    tools: McpToolDescriptor[],
    /** Route urls */
    routes: McpServiceManifest['routes'],
    /** Start the listener */
    start: (input?: McpStartInput) => Promise<McpServerHandle>,
    /** Read admin stats */
    stats: () => McpStatsData,
    /** Build time files */
    assets: () => McpAsset[],
    /** Write build time files */
    staticAssets: (input: { wellKnownDir: string }) => void,
    /** Llms.txt section */
    llmsSection: () => string,
    /** Client setup snippets */
    clientSnippets: () => McpClientSnippets,
}

/** Rate window */
interface McpRateWindow {
    /** Window start (ms) */
    start: number,
    /** Requests in window */
    count: number,
}

/** Rate guard */
interface McpRateGuard {
    /** Take one request from a window */
    allow: (input: {
        key: string,
        max: number,
        windowMs: number,
    }) => boolean,
}

/** Credit totals */
interface McpCreditTotals {
    /** Credits bought */
    sold: number,
    /** Credits spent */
    spent: number,
    /** Credits remaining */
    balance: number,
}

/** Credit ledger */
interface McpLedger {
    /** Client id behind a key */
    clientIdOfKey: (input: { key: string }) => string | undefined,
    /** Client hmac */
    hmacOf: (input: { clientId: string }) => string,
    /** Mint a key and grant credits */
    grant: (input: {
        credits: number,
        name?: string,
        bearer?: boolean,
    }) => McpPackRes | undefined,
    /** Debit credits */
    charge: (input: {
        clientId: string,
        credits: number,
        tool: string,
    }) => boolean,
    /** Refund credits */
    refund: (input: {
        clientId: string,
        credits: number,
        tool: string,
    }) => boolean,
    /** One client balance */
    balance: (input: { clientId: string }) => McpBalanceData,
    /** Every client state */
    rows: () => McpClientState[],
    /** Credit totals */
    totals: () => McpCreditTotals,
}

/** Counter store */
interface McpStatsStore {
    /** Count a free call */
    recordFree: (input: { tool: string }) => void,
    /** Count a failed call */
    recordFailed: (input: { tool: string }) => void,
    /** Count a refund */
    recordRefund: (input: { tool: string }) => void,
    /** Count a withdrawal */
    recordWithdraw: (input: { amountSat: number }) => void,
    /** Current counters */
    snapshot: () => McpStatsFile,
}

/** Lightning node */
interface McpNode {
    /** Node reachable flag */
    ready: () => boolean,
    /** Node client, started on demand */
    client: () => McpLightningClient | undefined,
}

/** Evm settler */
interface McpEvmSettler {
    /** Live accepts for a pack */
    accepts: () => Promise<McpAccept[]>,
    /** Verify then settle a signed accept */
    settle: (input: { header: string }) => Promise<McpEvmSettleRes>,
}

/** Rpc deps */
interface McpRpcDeps {
    /** Resolved settings */
    settings: McpSettings,
    /** Tool catalog */
    catalog: McpCatalog,
    /** Price card */
    pricing: McpPricingData,
    /** Credit ledger */
    ledger: McpLedger,
    /** Counter store */
    stats: McpStatsStore,
    /** Lightning node */
    node: McpNode,
    /** Rate guard */
    rate: McpRateGuard,
}

/** Pack deps */
interface McpPackDeps {
    /** Resolved settings */
    settings: McpSettings,
    /** Price card */
    pricing: McpPricingData,
    /** Credit ledger */
    ledger: McpLedger,
    /** Counter store */
    stats: McpStatsStore,
    /** Lightning node */
    node: McpNode,
    /** Evm settler */
    evm?: McpEvmSettler,
    /** Replay store */
    store: LN402Store,
    /** Challenge macaroon */
    macaroon: LN402Macaroon,
    /** Rate guard */
    rate: McpRateGuard,
}

/** Session deps */
interface McpSessionDeps {
    /** Resolved settings */
    settings: McpSettings,
    /** Credit ledger */
    ledger: McpLedger,
    /** Counter store */
    stats: McpStatsStore,
    /** Lightning node */
    node: McpNode,
    /** Rate guard */
    rate: McpRateGuard,
}

/** Manifest deps */
interface McpManifestDeps {
    /** Resolved settings */
    settings: McpSettings,
    /** Price card */
    pricing: McpPricingData,
    /** Lightning node */
    node: McpNode,
    /** Evm settler */
    evm?: McpEvmSettler,
}

/** Withdraw deps */
interface McpWithdrawDeps {
    /** State folder */
    storageDir: string,
    /** Payment timeout (s) */
    maxTimeSeconds: number,
    /** Counter store */
    stats: McpStatsStore,
    /** Lightning node */
    node: McpNode,
}

/** Stats deps */
interface McpStatsDeps {
    /** Resolved settings */
    settings: McpSettings,
    /** Tool catalog */
    catalog: McpCatalog,
    /** Credit ledger */
    ledger: McpLedger,
    /** Counter store */
    stats: McpStatsStore,
    /** Lightning node */
    node?: McpNode,
}

export {
    McpCoin,
    McpChain,
    McpScheme,
    McpRoute,
    McpManifestRoute,
    McpHttpMethod,
    McpFile,
    McpHeader,
    McpBodyType,
    McpError,
    McpMethod,
    McpRpcCode,
    McpDefaultTool,
    McpLedgerTag,
    McpRateTag,
    McpSessionStatus,
    McpWithdrawError,
    McpAddressKind,
    McpCliCommand,
    McpCliInput,
    McpConnectOptions,
    McpTokenFile,
    McpJson,
    McpJsonObject,
    McpToolOutput,
    McpLightningClient,
    McpContent,
    McpServerInfo,
    McpRpcResult,
    McpSchema,
    McpNetwork,
    McpCatalog,
    McpServiceConfig,
    McpInstall,
    McpServiceManifest,
    McpManifestTool,
    McpAsset,
    McpClientSnippets,
    McpManifestInput,
    McpBuildCompiler,
    McpBuildCompilation,
    McpToolContext,
    McpToolRun,
    McpToolRunFn,
    McpToolDefinition,
    McpToolDeclaration,
    McpTool,
    McpResolveInput,
    McpResolver,
    McpPaymentRow,
    McpPricingRow,
    McpChainRow,
    McpLightningPack,
    McpPaymentSettings,
    McpGuard,
    McpGuardInput,
    McpLimitsConfig,
    McpServerConfig,
    McpSiteConfig,
    McpLimits,
    McpFacilitatorConfig,
    McpFacilitatorSettings,
    McpRelayerConfig,
    McpRelayerSettleRequest,
    McpRelayerSettleResponse,
    McpEvmAuthorization,
    McpEvmAuthorizationResult,
    McpEvmSettings,
    McpEvmRow,
    McpSettings,
    McpSecrets,
    McpLedgerLine,
    McpToolUsage,
    McpClientState,
    McpPackRes,
    McpBalanceToolUsage,
    McpBalanceData,
    McpPricingTool,
    McpPricingData,
    McpToolPriceMeta,
    McpToolDescriptor,
    McpRefused,
    McpRpcRequest,
    McpRpcError,
    McpRpcResponse,
    McpToolCallParams,
    McpCallInput,
    McpUserStats,
    McpStatsToolUsage,
    McpFundsData,
    McpStatsData,
    McpStatsStored,
    McpStatsToolCounter,
    McpStatsFile,
    McpWithdrawInput,
    McpWithdrawResult,
    McpWithdrawAudit,
    McpSession,
    McpSessionObj,
    McpSessionReq,
    McpSessionCreate,
    McpSessionOpen,
    McpSessionRefused,
    McpSessionPoll,
    McpTopUp,
    McpAccept,
    McpResource,
    McpPaymentRequired,
    McpX402Accept,
    McpX402Resource,
    McpX402Manifest,
    McpRequest,
    McpData,
    McpReplyBody,
    McpEvmSettleRes,
    McpServerHandle,
    McpStartInput,
    McpSite,
    McpRateWindow,
    McpRateGuard,
    McpCreditTotals,
    McpLedger,
    McpStatsStore,
    McpNode,
    McpEvmSettler,
    McpRpcDeps,
    McpPackDeps,
    McpSessionDeps,
    McpManifestDeps,
    McpWithdrawDeps,
    McpStatsDeps,
};
