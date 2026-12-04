import { McpClientSnippets, McpRegistryServer, McpServiceManifest, McpSettings, McpToolDescriptor } from '../types';
declare const 
/** Build the service manifest */
manifestBuild: ({ settings, tools }: {
    settings: McpSettings;
    tools: McpToolDescriptor[];
}) => McpServiceManifest, 
/** Registry server file */
registryBuild: ({ manifest, domain }: {
    manifest: McpServiceManifest;
    domain?: string;
}) => McpRegistryServer, 
/** Llms txt section */
llmsSection: ({ manifest }: {
    manifest: McpServiceManifest;
}) => string, 
/** Client setup snippets */
clientSnippets: ({ manifest }: {
    manifest: McpServiceManifest;
}) => McpClientSnippets;
export { clientSnippets, llmsSection, manifestBuild, registryBuild, };
