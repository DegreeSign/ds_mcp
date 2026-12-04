import { randomBytes } from 'node:crypto';
import {
    chmodSync,
    existsSync,
    mkdirSync,
    readFileSync,
    renameSync,
    statSync,
    writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { McpFile, McpSecrets } from '../types';

const
    /** Secret file version */
    secretsVersion = 1,
    /** Secret shape */
    secretsPattern = /^[0-9a-f]{64}$/,
    /** Owner only mode */
    ownerMode = 0o600,
    /** Random secret */
    secretNew = (): string => randomBytes(32).toString(`hex`),
    /** Load or create the shared secrets */
    secretsLoad = ({ storageDir }: { storageDir: string }): McpSecrets => {
        const
            folder = storageDir,
            file = join(folder, McpFile.secrets);

        mkdirSync(folder, { recursive: true, mode: 0o700 });

        let stored: McpSecrets | undefined;
        if (existsSync(file)) {
            try {
                const parsed = JSON.parse(readFileSync(file, `utf8`));
                if (!parsed || typeof parsed != `object`)
                    throw new Error(`not an object`);
                for (const field of [`hmacSecret`, `macaroonRootKey`])
                    if (
                        parsed[field] != undefined
                        && !secretsPattern.test(`${parsed[field]}`)
                    ) throw new Error(`${field} is malformed`);
                stored = parsed as McpSecrets;
            } catch (e) {
                throw new Error(`secrets file ${file} is corrupt`, {
                    cause: e,
                });
            };
        };

        const
            secrets: McpSecrets = {
                version: secretsVersion,
                hmacSecret: stored?.hmacSecret || secretNew(),
                macaroonRootKey: stored?.macaroonRootKey || secretNew(),
            },
            missing = !stored?.hmacSecret || !stored?.macaroonRootKey;

        if (missing || !stored) {
            const temp = `${file}.${process.pid}.tmp`;
            writeFileSync(temp, JSON.stringify(secrets, null, 2), {
                mode: ownerMode,
            });
            renameSync(temp, file);
        };

        if ((statSync(file).mode & 0o777) != ownerMode)
            chmodSync(file, ownerMode);

        return secrets;
    };

export {
    secretsLoad,
};
