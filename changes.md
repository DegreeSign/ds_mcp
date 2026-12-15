## DegreeSign MCP - Change Log

## 0.3.2
- `McpFacilitatorConfig` configures local EVM settlement.
- `facilitator` takes RPC and relayer settings.
- `facilitatorTimeoutMs` is removed.
- `McpRelayerConfig` configures managed settlement.
- Managed accepts use settlement contracts.

## 0.3.1
- `McpPaymentRow.payTo` accepts an address array.
- `McpEvmRow.payTo` is now an address array.

## 0.3.0
- `McpGuardInput.ips` holds the resolved IP.
- `McpToolContext.ips` holds the resolved IP.

## 0.2.2
- `McpRoute.pricing` and `McpManifestRoute.pricing` are removed.
- The price card route is removed.
- `staticAssets` stops writing the price card.
- The `--pricing` command reads the manifest.

## 0.2.1
- The account routes move under `/account`.
- `McpManifestRoute.me` is now `account`.
- Manifest includes the price card.

## 0.1.9
- `McpSite.writeAssets` is now `staticAssets({ wellKnownDir })`.
- `staticAssets` also writes the price card.
- The price card route is `/.well-known/mcp_pricing.json`.
- The `/health` route is removed.
- `registryBuild` and the registry types are removed.
- `McpSiteConfig.domain` is removed.

## 0.1.5
- `McpRefused.payment` carries a `McpTopUp` offer, with a scan-ready QR data URI, on a refused paid call.
- `McpTopUp`, `McpSessionOpen` and `McpSessionRefused` are exported.

## 0.1.4
- The `degreesign-mcp stats` and `degreesign-mcp withdraw` commands are removed.

## 0.1.3
- `McpCoin.btc` is now `McpCoin.sats` with the value `SATS`.
- `McpServerHandle.withdraw` is now `McpServerHandle.withdrawSats`.
- `McpWithdrawInput.amountSat` and `McpWithdrawResult.amountSat` are now `amount`.
