import { McpNetwork, McpSettings, McpSiteConfig } from '../types';
declare const 
/** Settlement service domain */
degreesignDomain = "degreesign.com", 
/** Managed relayer url */
mcpRelayerUrl = "https://srv.degreesign.com/mcp/settle", 
/** Settlement contracts by network */
mcpSettlementContracts: Partial<Record<McpNetwork, string>>, 
/** Resolved server settings */
configResolve: ({ config }: {
    config: McpSiteConfig;
}) => McpSettings;
export { configResolve, degreesignDomain, mcpRelayerUrl, mcpSettlementContracts, };
