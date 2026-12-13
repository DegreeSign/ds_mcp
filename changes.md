## DegreeSign MCP - Change Log

## 0.1.6
- A refused tool call no longer logs an error stack.

## 0.1.5
- `McpRefused.payment` carries a `McpTopUp` offer, with a scan-ready QR data URI, on a refused paid call.
- `McpTopUp`, `McpSessionOpen` and `McpSessionRefused` are exported.

## 0.1.4
- The `degreesign-mcp stats` and `degreesign-mcp withdraw` commands are removed.

## 0.1.3
- `McpCoin.btc` is now `McpCoin.sats` with the value `SATS`.
- `McpServerHandle.withdraw` is now `McpServerHandle.withdrawSats`.
- `McpWithdrawInput.amountSat` and `McpWithdrawResult.amountSat` are now `amount`.
