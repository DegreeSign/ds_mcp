import * as path from 'path';
import * as webpack from 'webpack';
import TerserPlugin from 'terser-webpack-plugin';

const
    externals = {
        '@degreesign/server': `commonjs @degreesign/server`,
        '@degreesign/utils': `commonjs @degreesign/utils`,
        '@coinexams/lightning': `commonjs @coinexams/lightning`,
        '@x402/core': `commonjs @x402/core`,
        'ethers': `commonjs ethers`,
    },
    base = (entry: string, filename: string): webpack.Configuration => ({
        entry,
        target: `node18`,
        resolve: {
            extensions: [`.ts`, `.js`],
            mainFields: [`module`, `main`],
            conditionNames: [`import`, `default`],
            aliasFields: [],
            preferRelative: true,
        },
        module: {
            rules: [{
                test: /\.ts$/,
                use: `ts-loader`,
                exclude: /node_modules/,
            }],
        },
        plugins: [
            new webpack.BannerPlugin({
                banner: `/*! MIT License. DegreeSign MCP Gateway. https://opensource.org/licenses/MIT */`,
                raw: true,
            }),
        ],
        optimization: {
            minimize: true,
            minimizer: [new TerserPlugin()],
            usedExports: true,
            sideEffects: false,
        },
        mode: `production`,
        externals,
        output: {
            path: path.resolve(__dirname, `dist/node`),
            filename,
            libraryTarget: `commonjs`,
            globalObject: `typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this)`,
        },
        node: {
            __dirname: false,
            __filename: false,
        },
    });

module.exports = [
    base(`./src/index.ts`, `degreesign.node.min.js`),
    base(`./src/cli.ts`, `cli.node.min.js`),
];
