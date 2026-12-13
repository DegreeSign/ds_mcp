import { createHash, randomBytes } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PaymentDirection } from '@coinexams/lightning';
import { oneMin, tN } from '@degreesign/utils';
import {
    McpBodyType,
    McpError,
    McpFile,
    McpHeader,
    McpRateTag,
    McpReplyBody,
    McpRequest,
    McpSession,
    McpSessionCreate,
    McpSessionDeps,
    McpSessionObj,
    McpSessionOpen,
    McpSessionRefused,
    McpSessionPoll,
    McpSessionReq,
    McpSessionStatus,
    McpSettings,
} from '../types';

const
    /** Session code size (hex chars) */
    sessionCodeSize = 8,
    /** Session guard window (ms) */
    sessionWindowMs = 10 * oneMin,
    /** Session file path */
    sessionFileOf = ({ settings }: { settings: McpSettings }): string =>
        join(settings.storageDir, McpFile.sessions),
    /** Json reply */
    sessionReply = ({ res, data, status }: {
        res: ServerResponse,
        data: McpReplyBody | McpSessionPoll | McpSessionCreate,
        status: number,
    }) => {
        res.writeHead(status, { [McpHeader.contentType]: McpBodyType.json });
        res.end(JSON.stringify(data));
    },
    /** Refused reply */
    sessionRefuse = ({ res, data }: {
        res: ServerResponse,
        data: McpReplyBody,
    }) => sessionReply({
        res,
        data,
        status: data.e == McpError.rateLimited ? 429
            : data.e == McpError.unavailable ? 503
                : data.e == McpError.invalid ? 400
                    : 200,
    }),
    /** Read live sessions */
    sessionRead = ({ settings }: { settings: McpSettings }): McpSessionObj => {
        const
            file = sessionFileOf({ settings }),
            now = tN(),
            sessions: McpSessionObj = {};
        if (!existsSync(file)) return sessions;
        try {
            const parsed = JSON.parse(
                readFileSync(file, `utf8`),
            ) as McpSessionObj;
            for (const code in parsed || {})
                if (parsed[code]?.expiresAt > now)
                    sessions[code] = parsed[code];
        } catch {
            console.log(`session file skipped`, file);
        };
        return sessions;
    },
    /** Write live sessions */
    sessionWrite = ({ settings, sessions }: {
        settings: McpSettings,
        sessions: McpSessionObj,
    }): boolean => {
        try {
            const file = sessionFileOf({ settings });
            mkdirSync(settings.storageDir, { recursive: true });
            writeFileSync(file, JSON.stringify(sessions));
            return true;
        } catch (e) {
            console.log(`session write failed`, e);
            return false;
        };
    },
    /** Checked fingerprint hash */
    sessionFingerprint = ({ body }: { body: McpSessionReq }):
        string | undefined => {
        const fingerprint = body?.fingerprint;
        if (typeof fingerprint != `string` || !fingerprint.trim()) return;
        return createHash(`sha256`).update(fingerprint.trim()).digest(`hex`);
    },
    /** Open a top-up session */
    sessionOpen = ({ deps, ips, fp }: {
        deps: McpSessionDeps,
        ips: string,
        fp?: string,
    }): McpSessionOpen => {
        const
            settings = deps.settings,
            lightning = settings.payment?.lightning,
            node = deps.node.client(),
            raw = fp || randomBytes(sessionCodeSize).toString(`hex`),
            hashed = createHash(`sha256`).update(raw.trim()).digest(`hex`),
            sessions = sessionRead({ settings }),
            liveCode = Object.keys(sessions).find(
                code => sessions[code]?.fp == hashed && !sessions[code]?.key,
            ) || ``,
            /** Refused session */
            reject = (e: McpError): McpSessionRefused => ({ e });

        // one live invoice per device
        const live = liveCode ? sessions[liveCode] : undefined;
        if (live) return {
            code: liveCode,
            invoice: live.invoice,
            expiresAt: live.expiresAt,
            ...(fp ? {} : { fingerprint: raw }),
        };

        if (!node || !lightning) return reject(McpError.unavailable);

        if (!deps.rate.allow({
            key: `${McpRateTag.session}:${ips}`,
            max: settings.limits.sessionPerTenMinutes,
            windowMs: sessionWindowMs,
        })) return reject(McpError.rateLimited);

        if (Object.keys(sessions).length >= settings.limits.sessionMax)
            return reject(McpError.rateLimited);

        const
            seconds = settings.limits.sessionMinutes * 60,
            invoice = node.invoiceNew({
                amountSat: lightning.sats,
                description: `${settings.service.name} mcp pack`,
                expirySeconds: seconds,
                restartOnFail: false,
            });
        if (!invoice) return reject(McpError.unavailable);

        let code = randomBytes(sessionCodeSize).toString(`hex`);
        while (sessions[code])
            code = randomBytes(sessionCodeSize).toString(`hex`);

        const
            expiresAt = tN() + seconds * 1000,
            session: McpSession = {
                fp: hashed,
                invoiceId: invoice.invoiceId,
                invoice: invoice.invoiceString,
                expiresAt,
                credits: lightning.credits,
            };
        sessions[code] = session;
        if (!sessionWrite({ settings, sessions }))
            return reject(McpError.unavailable);

        return {
            code,
            invoice: session.invoice,
            expiresAt,
            ...(fp ? {} : { fingerprint: raw }),
        };
    },
    /** Open a top-up session reply */
    sessionCreate = ({ deps, res, ips, fp }: {
        deps: McpSessionDeps,
        res: ServerResponse,
        ips: string,
        fp: string,
    }) => {
        const opened = sessionOpen({ deps, ips, fp });
        if (`e` in opened) sessionRefuse({ res, data: opened });
        else sessionReply({ res, status: 200, data: opened });
    },
    /** Poll a top-up session */
    sessionPoll = ({ deps, res, code, fp }: {
        deps: McpSessionDeps,
        res: ServerResponse,
        code: string,
        fp: string,
    }) => {
        const
            settings = deps.settings,
            sessions = sessionRead({ settings }),
            session = sessions[code];

        // unknown code or device
        if (!session || session.fp != fp) {
            sessionRefuse({ res, data: { e: McpError.expired } });
            return;
        };

        // spent session, answer again
        if (session.key) {
            if (!session.hmac) {
                sessionRefuse({ res, data: { e: McpError.expired } });
                return;
            };
            sessionReply({
                res,
                status: 200,
                data: {
                    status: McpSessionStatus.paid,
                    credits: session.credits,
                    key: session.key,
                    hmac: session.hmac,
                    token: session.key?.startsWith(`ds_`)
                        ? session.key
                        : undefined,
                },
            });
            return;
        };

        const node = deps.node.client();
        if (!node) {
            sessionRefuse({ res, data: { e: McpError.unavailable } });
            return;
        };

        const payment = node.invoiceStatus({
            invoiceId: session.invoiceId,
            type: PaymentDirection.Incoming,
        });
        if (!payment) {
            sessionRefuse({ res, data: { e: McpError.unavailable } });
            return;
        };

        // pending until paid
        if (!payment.isPaid) {
            if (`isExpired` in payment && payment.isExpired) {
                sessionRefuse({ res, data: { e: McpError.expired } });
                return;
            };
            sessionReply({
                res,
                status: 200,
                data: { status: McpSessionStatus.pending },
            });
            return;
        };

        const mint = deps.ledger.grant({
            credits: session.credits,
            name: `credit pack`,
            bearer: true,
        });
        if (!mint) {
            sessionRefuse({ res, data: { e: McpError.unavailable } });
            return;
        };

        session.key = mint.key;
        session.hmac = mint.hmac;
        if (!sessionWrite({ settings, sessions }))
            console.log(`session key unsaved`, code);

        sessionReply({
            res,
            status: 200,
            data: {
                status: McpSessionStatus.paid,
                credits: mint.credits,
                key: mint.key,
                hmac: mint.hmac,
                token: mint.key,
            },
        });
    },
    /** Top-up route */
    sessionProcess = ({ deps, req, res, ips }: {
        deps: McpSessionDeps,
        req: McpRequest,
        res: ServerResponse,
        ips: string,
    }) => {
        try {
            const
                body = (req.body || {}) as McpSessionReq,
                fp = sessionFingerprint({ body });
            if (!fp) {
                sessionRefuse({ res, data: { e: McpError.invalid } });
                return;
            };
            const code = `${body?.c || ``}`.trim();
            if (code) sessionPoll({ deps, res, code, fp });
            else sessionCreate({
                deps,
                res,
                ips,
                fp: `${body?.fingerprint || ``}`.trim(),
            });
        } catch (e) {
            console.log(`session process failed`, e);
            sessionRefuse({ res, data: { e: McpError.unavailable } });
        };
    };

export {
    sessionOpen,
    sessionProcess,
};
