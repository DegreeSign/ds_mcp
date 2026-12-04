import { McpTokenFile } from '../types';
declare const 
/** Target as absolute url */
targetUrlOf: ({ target }: {
    target: string;
}) => string, 
/** Bare lowercase host */
tokenHostOf: ({ target }: {
    target: string;
}) => string, 
/** Read one stored token */
tokenRead: ({ host }: {
    host: string;
}) => McpTokenFile | undefined, 
/** Write one stored token */
tokenWrite: ({ host, token }: {
    host: string;
    token: string;
}) => boolean, 
/** Delete one stored token */
tokenForget: ({ host }: {
    host: string;
}) => boolean;
export { tokenHostOf, tokenRead, tokenWrite, tokenForget, targetUrlOf, };
