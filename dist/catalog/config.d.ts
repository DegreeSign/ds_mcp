import { McpSettings, McpSiteConfig } from '../types';
declare const 
/** Resolved server settings */
configResolve: ({ config }: {
    config: McpSiteConfig;
}) => McpSettings;
export { configResolve, };
