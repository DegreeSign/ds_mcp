import { McpManifestDeps, McpX402Manifest } from '../types';
declare class ManifestSource {
    private readonly deps;
    private cache;
    private cachedAt;
    constructor({ deps }: {
        deps: McpManifestDeps;
    });
    /** Live payment manifest */
    read(): Promise<McpX402Manifest | undefined>;
}
export { ManifestSource, };
