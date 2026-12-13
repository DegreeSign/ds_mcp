declare const 
/** Scan-ready qr of a bolt11 invoice */
payQr: ({ invoice }: {
    invoice: string;
}) => Promise<string>;
export { payQr, };
