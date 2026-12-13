import { McpClientSnippets, McpServiceManifest, McpSettings, McpToolDescriptor } from '../types';
declare const 
/** Build the service manifest */
manifestBuild: ({ settings, tools }: {
    settings: McpSettings;
    tools: McpToolDescriptor[];
}) => McpServiceManifest, 
/** Llms txt section */
llmsSection: ({ manifest }: {
    manifest: McpServiceManifest;
}) => string, 
/** Client setup snippets */
clientSnippets: ({ manifest }: {
    manifest: McpServiceManifest;
}) => McpClientSnippets;
export { clientSnippets, llmsSection, manifestBuild, };
