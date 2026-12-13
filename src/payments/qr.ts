import QRCode from 'qrcode';

const
    /** Qr image width (px) */
    payQrWidth = 400,
    /** Qr quiet zone (modules) */
    payQrMargin = 10,
    /** Scan-ready qr of a bolt11 invoice */
    payQr = async ({ invoice }: { invoice: string }): Promise<string> =>
        QRCode.toDataURL(invoice, {
            errorCorrectionLevel: `M`,
            margin: payQrMargin,
            width: payQrWidth,
        });

export {
    payQr,
};
