import { McpSchema } from '../types';
declare const 
/** Empty argument schema */
schemaEmpty: McpSchema, 
/** Object schema builder */
schemaObject: (properties: {
    [key: string]: McpSchema;
}) => McpSchema, 
/** Array schema builder */
schemaArray: ({ items, minItems, maxItems }: {
    items: McpSchema;
    minItems?: number;
    maxItems?: number;
}) => McpSchema, 
/** String schema builder */
schemaString: ({ enum: values, default: initial }: {
    enum?: string[];
    default?: string;
}) => McpSchema, 
/** Integer schema builder */
schemaInteger: ({ minimum, maximum, default: initial }: {
    minimum?: number;
    maximum?: number;
    default?: number;
}) => McpSchema, 
/** Number schema builder */
schemaNumber: ({ minimum, maximum, default: initial }: {
    minimum?: number;
    maximum?: number;
    default?: number;
}) => McpSchema, 
/** Boolean schema builder */
schemaBoolean: ({ default: initial }: {
    default?: boolean;
}) => McpSchema;
export { schemaEmpty, schemaObject, schemaArray, schemaString, schemaInteger, schemaNumber, schemaBoolean, };
