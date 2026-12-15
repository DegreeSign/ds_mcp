# @degreesign/mcp

Self-hosted MCP monetisation gateway: sell JSON-RPC tools per call with credits, signed keys, Lightning invoices and USDC settlement, plus admin stats and payouts.

[![npm](https://img.shields.io/npm/v/@degreesign/mcp.svg)](https://www.npmjs.com/package/@degreesign/mcp)
[![license](https://img.shields.io/npm/l/@degreesign/mcp.svg)](./LICENSE)
[![node](https://img.shields.io/node/v/@degreesign/mcp.svg)](https://nodejs.org)

- [Why](#why)
- [Install](#install)
- [Quick start](#quick-start)
- [Config reference](#config-reference)
- [Default tools](#default-tools)
- [Routes](#routes)
- [How a 402 pack works](#how-a-402-pack-works)
- [Connect an agent](#connect-an-agent)
- [Admin stats](#admin-stats)
- [Withdrawals](#withdrawals)
- [Running under pm2](#running-under-pm2)
- [Reverse proxy and firewall](#reverse-proxy-and-firewall)
- [Secrets, backup and rotation](#secrets-backup-and-rotation)
- [Limits](#limits)
- [Security notes](#security-notes)
- [API reference](#api-reference)
- [Architecture](#architecture)
- [FAQ](#faq)
- [Keywords](#keywords)

## Why

An MCP client is a program. It cannot sign a contract or open a billing account, but it can read a price, pay an invoice and resend a signed call.

This package turns one TypeScript file into a gateway that does exactly that and nothing else:

- **Credits, not subscriptions.** Every paid call debits a credit ledger before the handler runs and refunds it if the handler throws, times out or returns something that cannot be serialised.
- **Two payment dialects.** A pack is sold through an L402/x402 challenge in sats over Lightning, or in USDC on Ethereum, Base, Polygon and Arbitrum.
- **Own facilitator.** Stablecoins settle directly through your RPC and relayer wallet; no hosted facilitator is called.
- **One folder of state.** Secrets, the credit ledger, counters, sessions and the withdrawal audit log live in one directory that you back up.
- **No admin surface.** Stats and withdrawals are on the returned handle, never on a public route.
- **Free defaults.** Every surface answers `get_pricing` and `get_balance` without a key, so an agent can price the API and read its own balance before buying.

## Install

```bash
yarn add @degreesign/mcp
```

```bash
npm install @degreesign/mcp
```

Node 18 or newer. The package bundles nothing but itself; the shared DegreeSign and Lightning packages are peer-installed as normal dependencies.

## Quick start

```ts
import { McpChain, McpCoin, startMcpServer } from '@degreesign/mcp'

const gateway = startMcpServer({
  port: 9323,
  publicUrl: 'https://mcp.example.com',
  storageDir: '/srv/example/mcp',
  service: {
    name: 'example',
    title: 'Example API',
    description: 'Pay-per-call example API',
    docs: 'https://example.com/agents',
    version: '1.0.0',
  },
  tools: [{
    name: 'lookup',
    description: 'Look up one record.',
    credits: 2,
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
      additionalProperties: false,
    },
    run: ({ args }) => ({ record: args.id }),
  }],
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
      payTo: '0x0000000000000000000000000000000000000000',
    },
    {
      coin: McpCoin.usdc,
      chain: McpChain.polygon,
      amount: 0.05,
      credits: 20,
      payTo: '0x1111111111111111111111111111111111111111',
    },
  ],
  facilitator: {
    rpc: {
      'eip155:8453': 'https://base-rpc.example',
      'eip155:137': ['https://polygon-rpc.example'],
    },
    relayerKey: process.env.MCP_RELAYER_KEY,
  },
})

// Admin only, never a public route.
console.log(gateway.stats())
gateway.withdrawSats({ amount: 1000, address: 'user@wallet.example' })
```

The first start writes `secrets.json` (mode `0600`) and the ledger folder. Later starts replay them, so keys and balances survive a restart.

## One-file integration

`createMcp` builds the catalog, the price card and the service manifest without starting anything. The same file is safe to import from a webpack config, a build script and your server; `start` is the only side effect.

```ts
import { createMcp, McpToolError, schemaObject, schemaString } from '@degreesign/mcp'

const mcp = createMcp({
  service: {
    name: 'example',
    title: 'Example API',
    docs: 'https://example.com/agents',
  },
  publicUrl: 'https://srv.example.com',
  port: 9323,
  storageDir: '/srv/example/mcp',
  payment: [
    { coin: McpCoin.sats, chain: McpChain.lightning, amount: 21, credits: 20 },
  ],
  tools: [{
    name: 'lookup',
    description: 'Look up one record.',
    credits: 2,
    inputSchema: schemaObject({ id: schemaString({}) }),
    run: ({ args }) => {
      if (!args.id) throw new McpToolError({ message: 'id is required' })
      return { record: args.id }
    },
  }],
})

export { mcp }
```

`inputSchema` defaults are filled before `run` sees the arguments, and a thrown `McpToolError` replies `invalidParams` with its message, so the agent learns what to fix.

Everything else reads from the same object, with no second source of truth:

```ts
// server entry
await mcp.start()

// build script
mcp.staticAssets({ wellKnownDir: 'public_html/.well-known' })

// llms.txt and llms-full.txt
const section = mcp.llmsSection()

// setup snippets for client docs
const { desktop, cursor, http } = mcp.clientSnippets()
```

`staticAssets({ wellKnownDir })` writes the static discovery files into the `.well-known` folder of a web root, for example `public_html/.well-known`: `mcp.json` (the service manifest, price card included). Call it from a build script or webpack config; it creates missing folders and never starts the listener.

For a webpack build, register the plugin with the same site and emit the manifest as a compilation asset:

```ts
new McpBuildPlugin({
  site: mcp,
  rawSource: (text) => new webpack.sources.RawSource(text),
})
```

`mcp.manifest`, `mcp.pricing`, `mcp.tools` and `mcp.routes` expose the resolved documents when a page or an admin view needs them.

## Config reference

`startMcpServer(config)` validates everything before the listener starts and throws on an invalid config.

| Field | Type | Notes |
|---|---|---|
| `port` | `number` | Listener port. A busy port is logged and the listener is skipped. |
| `publicUrl` | `string` | Public base URL, trailing slash stripped. Used for links and request binding. |
| `storageDir` | `string` | State folder. Created if missing. |
| `service` | `McpServiceConfig` | `name` is required; `title`, `description`, `docs` and `version` are optional. |
| `tools` | `McpToolDefinition[]` | At least one tool. Names match `/^[a-z][a-z0-9_]{1,47}$/`, are unique, and cannot be `get_pricing` or `get_balance`. |
| `payment` | `McpPaymentRow[]` | Required when any tool costs credits. Each rail sets `coin`, `chain`, `amount` and the `credits` a settled pack grants; an EVM rail also needs its own `payTo`, either one `0x` address or a non-empty array of them. |
| `facilitator` | `McpFacilitatorConfig` | Optional EVM facilitator override. When omitted, EVM rails use the built-in DegreeSign managed relayer at `mcpRelayerUrl` with the settlement contracts in `mcpSettlementContracts`. Pass `rpc` + `relayerKey` for self-hosted settlement, or `rpc` + `relayer` to combine local validation with a managed relayer. `timeoutMs` defaults to 15000. |
| `limits` | `McpLimitsConfig` | Optional overrides for the defaults below. |
| `allowedOrigins` | `string[]` | Browser origins echoed in CORS replies. |
| `aliases` | `string[]` | Extra paths that answer the same JSON-RPC surface, such as `/api/mcp`. |
| `guard` | `McpGuard` | `({ ips, req, endPoint }) => boolean`, run in the request gate; `ips` is the resolved IP. |

### Tool definition

```ts
interface McpToolDefinition {
  name: string
  description: string
  credits: number
  inputSchema?: McpSchema
  timeoutMs?: number
  run: (input: McpToolRun) => McpToolOutput | Promise<McpToolOutput>
}

interface McpToolRun {
  args: McpJsonObject
  ctx: McpToolContext
}

interface McpToolContext {
  clientId?: string
  ips: string
  signal: AbortSignal
  tool: string
}
```

`credits` is a non-negative integer; `0` means free. `inputSchema` defaults to an empty object schema. `timeoutMs` defaults to `limits.toolTimeoutMs`.

A tool can also be declared without a handler, so a site keeps only its data routes:

```ts
import { McpToolDeclaration } from '@degreesign/mcp'

const tools: McpToolDeclaration[] = [{
  name: 'list_coins',
  description: 'Coins by score or volume.',
  credits: 0,
  inputSchema: { type: 'object', properties: {} },
  path: '/tools/list_coins',
  method: McpHttpMethod.post,
}]
```

The gateway picks a runner per call: `run`, then the injected `resolve` callback, then `fetch(origin + path)`. Pass `resolve` to keep the data in process, or `origin` to proxy to the site's own routes.

### Payment rails

`payment` is one array of accepted rails. Every row sets the `credits` a settled pack grants, so Lightning and each chain can grant different amounts, and each tool keeps its own `credits` cost per call.

```ts
payment: [
  { coin: McpCoin.sats, chain: McpChain.lightning, amount: 21, credits: 20 },
  {
    coin: McpCoin.usdc,
    chain: McpChain.base,
    amount: 0.05,
    credits: 20,
    payTo: '0x0000000000000000000000000000000000000000',
  },
],
```

`amount` is sats for the Lightning rail and token units for an EVM rail. `payTo` is required on EVM rails and every rail carries its own address; it accepts one `0x` address or a non-empty array of addresses. An array rotates the advertised address on each new 402 challenge and settlement accepts any configured address. A Lightning-only, an EVM-only or a mixed array all validate; without a Lightning rail the device top-up route replies `unavailable`.

The free `get_pricing` tool publishes this list, and the service manifest embeds it:

```json
{
  "service": "example",
  "payment": [
    { "coin": "SATS", "chain": "lightning", "amount": 21, "credits": 20 },
    { "coin": "USDC", "chain": 8453, "amount": 0.05, "credits": 20 }
  ],
  "tools": [
    { "name": "lookup", "credits": 2 },
    { "name": "get_pricing", "credits": 0 },
    { "name": "get_balance", "credits": 0 }
  ],
  "endpoint": "https://mcp.example.com/mcp",
  "docs": "https://example.com/agents"
}
```

### EVM rails

Each EVM rail resolves to a bundled mainnet row. `McpCoin` and `McpChain` are exported, so a provider never writes a chain id or symbol as a raw literal.

- `payTo` sits on the rail itself and is a `0x` receiving address or a non-empty array of them. An array rotates the advertised address on each new 402 challenge and settlement accepts any configured address.
- Supported pairs: `McpCoin.usdc` on `McpChain.ethereum`, `base`, `polygon` or `arbitrum`. Any other coin or chain fails config validation, as does a duplicate `coin:chain`.
- `facilitator.rpc` maps each configured network to an RPC URL or an ordered fallback array. The same RPC list validates authorisations and, in self-hosted mode, submits settlement, matching provider fallback behaviour. `facilitator.relayerKey` is the private key that pays gas for settlement and can stay in an environment variable.
- A rail with a missing or non-positive `amount` or `credits` fails config validation.

### Managed settlement relayer

A provider can delegate gas and settlement to the built-in DegreeSign managed relayer instead of holding `relayerKey`. Omit `facilitator` entirely to use the default `mcpRelayerUrl` and `mcpSettlementContracts`:

```ts
payment: [
  {
    coin: McpCoin.usdc,
    chain: McpChain.base,
    amount: 0.05,
    credits: 20,
    payTo: '0x1111111111111111111111111111111111111111',
  },
]
```

To override the relayer URL or contracts:

```ts
facilitator: {
  relayer: {
    url: 'https://srv.degreesign.com/mcp/settle',
    apiKey: process.env.DEGREESIGN_RELAYER_KEY,
    contract: { 'eip155:8453': '0x...' },
  },
}
```

In managed mode the 402 accept points `payTo` at the settlement contract and carries the merchant `payout` address in `extra`. The managed relayer calls `settle` on the contract, which pulls the signed USDC amount and splits a 0.1% fee to the DegreeSign wallet and the remainder to `payout` in one transaction. The provider never stores a gas key, and local `rpc` stays optional because validation runs on the DegreeSign relayer side.

Bundled rows, all USDC with an EIP-3009 domain and 6 decimals:

| Chain id | Network | Asset |
|---|---|---|
| `1` | `eip155:1` | `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48` |
| `8453` | `eip155:8453` | `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` |
| `137` | `eip155:137` | `0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359` |
| `42161` | `eip155:42161` | `0xaf88d065e77c8cC2239327C5EDb3A432268e5831` |

## Default tools

The package always adds two free tools, so an agent can price the surface and check its own account without calling a provider tool.

| Tool | Returns |
|---|---|
| `get_pricing` | Accepted rails with their coin, chain, amount and credits, plus per-tool credits, endpoint and docs. Also embedded in the service manifest. |
| `get_balance` | The caller's balance and per-tool usage. Free, never debits, never shows another client. |

`get_balance` identifies the caller from the bearer token or from the `key` and `signature` in the same JSON-RPC body:

- Valid key: `{ authenticated: true, clientId, name, balance, bought, spent, calls, last, tools }`.
- No key: `{ authenticated: false, balance: 0, bought: 0, spent: 0, calls: 0, tools: [] }`.
- Key present but invalid or tampered: `-32602`.

## Routes

| Route | Method | Behaviour |
|---|---|---|
| `/mcp` | `POST` | JSON-RPC. Free tools keyless, paid tools with `Authorization: Bearer ds_…` or `key` plus `signature`. |
| `/account` | `GET` | Balance for the bearer token; `401` when it is missing or unknown. |
| `/.well-known/mcp.json` | `GET` | Service manifest: schema version, service, routes, install hints, pack, tools and the price card. |
| `/account/pack` | `POST` | 402 challenge, settle in sats or USDC, mint a key and credits. |
| `/account/session` | `POST` | Create a device top-up or poll with `{ fingerprint, c }`. |
| `/.well-known/x402.json` | `GET` | Live payment manifest. |

Payment routes are registered only when at least one tool costs credits. Every alias from `aliases` answers the same surface as `/mcp`.

## How a 402 pack works

1. A client posts to `/account/pack`. The reply is `402` with `PAYMENT-REQUIRED` (x402) and, when a Lightning rail is configured, `WWW-Authenticate` (L402). It carries one Lightning accept plus one accept per configured EVM rail. A client that does not accept JSON gets a plain-text price card.
2. The client pays the invoice, or signs an EIP-3009 authorisation for the stablecoin amount.
3. The client resends the request with `Authorization: L402 <macaroon>:<preimage>` or `PAYMENT-SIGNATURE` (base64 payload).
4. The gateway verifies, claims the settlement once, mints `{ credits, key, hmac }` and replies with a `PAYMENT-RESPONSE` receipt.

A paid tool call refused for a missing key or an empty balance carries the same offer inside the JSON-RPC error: `McpRefused.payment` holds the sats price, the credits it grants, the BOLT11 invoice, a PNG QR data URI, the session code and fingerprint, and the poll URL. An agent shows the QR, the human pays, and the agent polls the code to receive its key.

An EVM rail's `amount` is in the token's own decimals, so `0.05` USDC on a six-decimal token is `50000` atomic units. Gas belongs to the relayer wallet, so price the pack above the relayer fee.

## Connect an agent

The package is also its own agent connector, so the agent machine needs no key and no HMAC. The domain is the command:

```bash
npx -y @degreesign/mcp coinexams.com
```

The command reads `https://coinexams.com/.well-known/mcp.json`, bridges stdin to the gateway over JSON-RPC, writes one JSON reply per line on stdout, and opens a Lightning top-up when credits run out. A bare host, an origin such as `https://srv.example.com`, and a direct manifest URL all work.

| Flag | Behaviour |
|---|---|
| `--balance` | Call `get_balance` and print the reply. |
| `--pricing` | Print the price card from the manifest. |
| `--tools` | List the tools the gateway serves. |
| `--forget` | Delete the stored token for that host. |

The token minted after a top-up lives in `~/.degreesign/mcp/<host>.json`, folder mode `0700` and file mode `0600`. `DEGREESIGN_HOME` moves the base folder and `DEGREESIGN_MCP_MANIFEST` overrides the manifest URL. The token is never printed.

## Admin stats

```ts
const stats = gateway.stats()
```

```ts
interface McpStatsData {
  service: McpServiceConfig
  publicUrl: string
  tools: { total: number, free: number, paid: number }
  calls: {
    total: number, free: number, paid: number,
    failed: number, refunded: number
  }
  credits: { sold: number, spent: number, balance: number }
  users: { count: number, rows: McpUserStats[] }
  toolsUsage: McpStatsToolUsage[]
  withdrawals: { count: number, totalSat: number, last?: string }
  node?: { balanceSat: number, feeCreditSat: number }
  since: string
  updated: string
}
```

Paid counts, spend, balances and per-tool usage come from the ledger. Free calls, failures, refunds and withdrawal totals come from `storageDir/stats.json`, flushed every 15 seconds. `node` is present only when the node is reachable.

## Withdrawals

```ts
gateway.withdrawSats({ amount: 1000, address: 'user@wallet.example' })
gateway.withdrawSats({ amount: 50000, address: 'bc1q...', feeRateSatByte: 5 })
```

- Amount is whole sats and positive. The onchain fee rate defaults to 5 sat/vB.
- The call is synchronous and blocks for up to `limits.withdrawMaxTimeSeconds` (default 60).
- The node balance is checked first; `insufficient_balance` sends nothing.
- One withdrawal at a time through `storageDir/withdraw.lock`.
- Every attempt appends one line to `storageDir/withdrawals.jsonl` with time, amount, address, payment id, hash, routing fee and error. The preimage is never returned or logged.

| Address | Path |
|---|---|
| `user@domain` | `fundsWithdraw` through `paylnaddress` |
| Onchain BTC address | `fundsWithdraw` through `sendtoaddress` |
| BOLT11 invoice | Returns `invalid_address` until `@coinexams/lightning` adds `/payinvoice` |

## Running under pm2

```bash
pm2 start ./gateway.js --name example-mcp
pm2 save
```

The package owns no daemon, so pm2 runs your entry file. Run it as root or with passwordless sudo so the Phoenix config can be read. A free-only config never touches Lightning, and a paid config keeps answering free tools while the node is unreachable.

## Reverse proxy and firewall

- Bind the listener to a loopback or private interface in front of your proxy. The listener does not take a host option yet, so use the firewall while port `9323` is reachable only from the proxy.
- Forward `X-Forwarded-For`; the gateway resolves the IP from it for rate limits and the guard.
- Set `trustedProxies` through `setServerConfig` from `@degreesign/server` whenever a CDN or hosting proxy sits in front, so that proxy hop is skipped.
- Keep the pack and session routes public; they are the paywall.
- Never expose `storageDir` over HTTP.

## Secrets, backup and rotation

`storageDir/secrets.json`:

```json
{
  "version": 1,
  "hmacSecret": "<64 hex>",
  "macaroonRootKey": "<64 hex>"
}
```

- Generated on first boot with mode `0600`, written through a temp file and an atomic rename.
- Read once at boot and never regenerated. A corrupt file stops startup.
- Missing fields are generated on upgrade; existing fields are kept.
- Rotation means deleting the file and restarting. That invalidates every key and every outstanding L402 token.
- Back up the whole `storageDir`: secrets, ledger, counters, sessions and the audit log.

## Limits

| Limit | Default |
|---|---|
| Request body | 64 KB inside the handler (1 MB at the SDK) |
| MCP calls per IP | 120 per minute |
| Pack challenges per IP | 20 per hour |
| Session creates per IP | 5 per 10 minutes |
| Live sessions | 200 |
| Session lifetime | 30 minutes |
| Tool timeout | 30 seconds |
| Lightning retry | 60 seconds |
| Withdraw timeout | 60 seconds |
| EVM challenge lifetime | 120 seconds |
| EVM facilitator timeout | 15 seconds |

## Security notes

- Only the SHA-256 of a key is stored; the client HMAC is derived on demand.
- Signatures are compared with `timingSafeEqual`.
- Every public write is validated the same way on the client and the server, then rejects with `ff` (504, no body) when the payload is malformed. The `guard` hook can add an IP blacklist.
- One signed authorisation settles once: Lightning replays are keyed by invoice hash and EVM replays by `{network}:{nonce}`, both in `storageDir/replay.json`.
- The relayer key and RPC endpoints stay in config and are never included in manifests, replies or routes.

## API reference

| Export | Kind | Purpose |
|---|---|---|
| `startMcpServer` | function | Validate the config, start the listener and return the server handle. |
| `createMcp` | function | Build one site: catalog, price card, manifest and `staticAssets` writer, without starting anything. |
| `defaultToolDescriptors` | const | The two free descriptor rows, `get_pricing` and `get_balance`. |
| `McpHttpMethod` | enum | Data route methods, `get` and `post`. |
| `McpManifestRoute` | enum | Manifest route keys. |
| `McpToolDeclaration`, `McpTool`, `McpResolveInput`, `McpResolver`, `McpInstall`, `McpManifestTool`, `McpServiceManifest` | types | Declarative tools and the service manifest. |
| `McpConnectOptions`, `McpTokenFile` | types | Connector flags and the stored token file. |
| `McpChain` | enum | `lightning`, `ethereum`, `base`, `polygon`, `arbitrum`. |
| `McpCoin` | enum | The accepted coins, `sats` and `usdc`. |
| `McpWithdrawError` | enum | Withdrawal refusal reasons. |
| `McpError` | enum | Refusal reasons used by the payment routes. |
| `McpRpcCode` | enum | JSON-RPC error codes. |
| `McpSessionStatus` | enum | Device session states. |
| `McpRoute` | enum | Served route names. |
| `McpServerConfig`, `McpServiceConfig`, `McpToolDefinition`, `McpToolRun`, `McpToolContext`, `McpPaymentRow`, `McpLimitsConfig`, `McpGuard` | types | Config surface. |
| `McpBalanceData`, `McpStatsData`, `McpUserStats`, `McpStatsToolUsage`, `McpFundsData`, `McpTopUp` | types | Admin, account and top-up replies. |
| `McpWithdrawInput`, `McpWithdrawResult`, `McpServerHandle` | types | Handle surface. |
| `McpSchema`, `McpJson`, `McpJsonObject`, `McpToolOutput` | types | Tool inputs and outputs. |

## Architecture

The dependency map lives at [degreesign.github.io/ds_mcp/architecture.html](https://degreesign.github.io/ds_mcp/architecture.html): every source file, its real definition lines, the typed relations, the tool-call flow, the pack flow and the session state machine.

Showcase and demo: [degreesign.github.io/ds_mcp](https://degreesign.github.io/ds_mcp/).

Source layout:

```text
src/index.ts        public entry
src/cli.ts          agent connector binary
src/types.ts        every type and enum
src/core/           schema, errors, auth, secrets, rate limit
src/payments/       lightning, evm, facilitator, pack, x402, withdraw
src/state/          credit ledger and usage counters
src/catalog/        config, tool catalog, resolver
src/publish/        manifest, site, webpack plugin
src/gateway/        server, JSON-RPC dispatch, device sessions
src/client/         connect bridge and per-host token store
```

## FAQ

**What is this package?**
A self-hosted MCP gateway that sells JSON-RPC tool calls with credits and L402/x402 settlement.

**Is it free?**
The package is MIT. Credits are your own price, paid by your clients in sats or USDC.

**Does it run on Node and in the browser?**
Node only, 18 or newer. It is a server process, not a browser library.

**Which dependencies does it add?**
`@degreesign/server`, `@degreesign/utils`, `@coinexams/lightning`, `@x402/core` and `ethers`.

**Is it TypeScript-first?**
Yes. Every config, reply and helper type ships in `dist/index.d.ts`.

**Does it need a framework?**
No. It owns its own listener on a port you choose, and it starts from one call.

## Keywords

mcp, model context protocol, json-rpc, ai agents, pay per call, credits, l402, x402, lightning, bolt11, bitcoin, usdc, eip-3009, base, polygon, arbitrum, self-hosted, monetisation gateway, nodejs, typescript, degreesign
