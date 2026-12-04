import type {
    McpBuildCompilation,
    McpBuildCompiler,
    McpSite,
} from '../types';

const
    /** Plugin label */
    pluginName = `degreesign-mcp`;

class McpBuildPlugin {
    private readonly site: McpSite;

    private readonly rawSource: (text: string) => object;

    constructor({ site, rawSource }: {
        site: McpSite,
        rawSource: (text: string) => object,
    }) {
        this.site = site;
        this.rawSource = rawSource;
    }

    /** Register the asset emit */
    apply(compiler: McpBuildCompiler) {
        compiler.hooks.thisCompilation.tap(pluginName, (compilation) => {
            compilation.hooks.processAssets.tap(
                {
                    name: pluginName,
                    stage: compilation.PROCESS_ASSETS_STAGE_REPORT,
                },
                () => {
                    for (const asset of this.site.assets())
                        compilation.emitAsset(
                            asset.path,
                            this.rawSource(asset.content),
                        );
                },
            );
        });
    }
}

export {
    McpBuildPlugin,
};