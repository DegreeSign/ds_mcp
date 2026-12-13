import { McpCatalog, McpPricingData, McpPricingRow, McpSettings, McpToolDescriptor } from '../types';
declare const 
/** Default free tools */
defaultToolDescriptors: McpToolDescriptor[], 
/** Build the tool catalog */
catalogBuild: ({ settings }: {
    settings: McpSettings;
}) => McpCatalog, 
/** Public payment rows */
paymentCardOf: ({ settings }: {
    settings: McpSettings;
}) => McpPricingRow[], 
/** Price card */
catalogPricing: ({ settings }: {
    settings: McpSettings;
}) => McpPricingData;
export { catalogBuild, catalogPricing, paymentCardOf, defaultToolDescriptors, };
