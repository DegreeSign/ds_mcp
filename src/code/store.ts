import {
    chmodSync,
    mkdirSync,
    readFileSync,
    renameSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { McpTokenFile } from '../types';

const
    /** Stored token version */
    tokenVersion = 1,
    /** Token folder name */
    tokenFolder = `mcp`,
    /** Token file extension */
    tokenExt = `.json`,
    /** Private folder mode */
    tokenDirMode = 0o700,
    /** Private file mode */
    tokenFileMode = 0o600,
    /** Token folder path */
    tokenDirOf = (): string => join(homedir(), `.degreesign`, tokenFolder),
    /** Token file path */
    tokenFileOf = ({ host }: { host: string }): string =>
        join(tokenDirOf(), `${host}${tokenExt}`),
    /** Url scheme test */
    targetScheme = /^[a-z][a-z0-9+.-]*:\/\//i,
    /** Target as absolute url */
    targetUrlOf = ({ target }: { target: string }): string =>
        targetScheme.test(target) ? target : `https://${target}`,
    /** Bare lowercase host */
    tokenHostOf = ({ target }: { target: string }): string =>
        new URL(targetUrlOf({ target })).hostname.toLowerCase(),
    /** Read one stored token */
    tokenRead = ({ host }: { host: string }): McpTokenFile | undefined => {
        try {
            const file = JSON.parse(
                readFileSync(tokenFileOf({ host }), `utf8`),
            ) as McpTokenFile;
            if (file?.v != tokenVersion || file?.host != host) return;
            return file.token ? file : undefined;
        } catch {
            return;
        };
    },
    /** Write one stored token */
    tokenWrite = ({ host, token }: {
        host: string,
        token: string,
    }): boolean => {
        const
            folder = tokenDirOf(),
            file = tokenFileOf({ host }),
            temp = `${file}.${process.pid}.tmp`,
            data: McpTokenFile = { v: tokenVersion, host, token };
        try {
            mkdirSync(folder, { recursive: true, mode: tokenDirMode });
            chmodSync(folder, tokenDirMode);
            writeFileSync(temp, JSON.stringify(data), { mode: tokenFileMode });
            chmodSync(temp, tokenFileMode);
            renameSync(temp, file);
            return true;
        } catch (e) {
            console.error(`token write failed`, host, e);
            return false;
        };
    },
    /** Delete one stored token */
    tokenForget = ({ host }: { host: string }): boolean => {
        try {
            rmSync(tokenFileOf({ host }), { force: true });
            return true;
        } catch (e) {
            console.error(`token forget failed`, host, e);
            return false;
        };
    };

export {
    tokenHostOf,
    tokenRead,
    tokenWrite,
    tokenForget,
    targetUrlOf,
};
