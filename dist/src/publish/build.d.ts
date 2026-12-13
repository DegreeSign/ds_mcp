import type { McpBuildCompiler, McpSite } from '../types';
declare class McpBuildPlugin {
    private readonly site;
    private readonly rawSource;
    constructor({ site, rawSource }: {
        site: McpSite;
        rawSource: (text: string) => object;
    });
    /** Register the asset emit */
    apply(compiler: McpBuildCompiler): void;
}
export { McpBuildPlugin, };
