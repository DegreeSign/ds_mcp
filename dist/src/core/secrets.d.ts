import { McpSecrets } from '../types';
declare const 
/** Load or create the shared secrets */
secretsLoad: ({ storageDir }: {
    storageDir: string;
}) => McpSecrets;
export { secretsLoad, };
