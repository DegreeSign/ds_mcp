import { McpSchema } from '../types';

const
    /** Empty argument schema */
    schemaEmpty: McpSchema = {
        type: `object`,
        properties: {},
        additionalProperties: false,
    },
    /** Apply optional members */
    schemaOptional = ({ schema, values, initial, minimum, maximum }: {
        schema: McpSchema,
        values?: string[],
        initial?: string | number | boolean,
        minimum?: number,
        maximum?: number,
    }): McpSchema => {
        if (values) schema.enum = values;
        if (typeof initial != `undefined`) schema.default = initial;
        if (typeof minimum != `undefined`) schema.minimum = minimum;
        if (typeof maximum != `undefined`) schema.maximum = maximum;
        return schema;
    },
    /** Object schema builder */
    schemaObject = (properties: { [key: string]: McpSchema }): McpSchema => {
        const
            required: string[] = [],
            schema: McpSchema = {
                type: `object`,
                properties,
                additionalProperties: false,
            };

        for (const key in properties)
            if (typeof properties[key]?.default == `undefined`)
                required.push(key);
        if (required.length) schema.required = required;

        return schema;
    },
    /** Array schema builder */
    schemaArray = ({ items, minItems, maxItems }: {
        items: McpSchema,
        minItems?: number,
        maxItems?: number,
    }): McpSchema => {
        const schema: McpSchema = { type: `array`, items };
        if (typeof minItems != `undefined`) schema.minItems = minItems;
        if (typeof maxItems != `undefined`) schema.maxItems = maxItems;
        return schema;
    },
    /** String schema builder */
    schemaString = ({ enum: values, default: initial }: {
        enum?: string[],
        default?: string,
    }): McpSchema => schemaOptional({
        schema: { type: `string` },
        values,
        initial,
    }),
    /** Integer schema builder */
    schemaInteger = ({ minimum, maximum, default: initial }: {
        minimum?: number,
        maximum?: number,
        default?: number,
    }): McpSchema => schemaOptional({
        schema: { type: `integer` },
        initial,
        minimum,
        maximum,
    }),
    /** Number schema builder */
    schemaNumber = ({ minimum, maximum, default: initial }: {
        minimum?: number,
        maximum?: number,
        default?: number,
    }): McpSchema => schemaOptional({
        schema: { type: `number` },
        initial,
        minimum,
        maximum,
    }),
    /** Boolean schema builder */
    schemaBoolean = ({ default: initial }: { default?: boolean }): McpSchema =>
        schemaOptional({ schema: { type: `boolean` }, initial });

export {
    schemaEmpty,
    schemaObject,
    schemaArray,
    schemaString,
    schemaInteger,
    schemaNumber,
    schemaBoolean,
};