import {
    McpBodyType,
    McpHeader,
    McpHttpMethod,
    McpJsonObject,
    McpResolver,
    McpTool,
    McpToolOutput,
    McpToolRun,
    McpToolRunFn,
} from '../types';
import { McpToolError } from '../core/errors';

const
    /** Query string for GET args */
    queryOf = ({ args }: { args: McpJsonObject }): string => {
        const query = new URLSearchParams();
        for (const key in args) {
            const value = args[key];
            if (value === undefined || value === null) continue;
            query.set(
                key,
                typeof value == `string` ? value : JSON.stringify(value),
            );
        };
        const text = query.toString();
        return text ? `?${text}` : ``;
    },
    /** Pick the runner for a tool */
    toolRunner = ({ tool, resolve, origin }: {
        tool: McpTool,
        resolve?: McpResolver,
        origin?: string,
    }): McpToolRunFn => {
        const
            handler = `run` in tool ? tool.run : undefined,
            path = `path` in tool && typeof tool.path == `string`
                ? tool.path
                : ``,
            method = `method` in tool
                ? tool.method || McpHttpMethod.post
                : McpHttpMethod.post;

        if (handler) return async (input) => handler(input);
        if (resolve) return async (input) => resolve({
            name: tool.name,
            path,
            method,
            args: input.args,
            ctx: input.ctx,
        });
        if (!origin) throw new Error(`tool ${tool.name} needs an origin`);

        return async (input: McpToolRun): Promise<McpToolOutput> => {
            const reply = await fetch(
                method == McpHttpMethod.get
                    ? `${origin}${path}${queryOf({ args: input.args })}`
                    : `${origin}${path}`,
                {
                    method,
                    headers: { [McpHeader.contentType]: McpBodyType.json },
                    body: method == McpHttpMethod.post
                        ? JSON.stringify(input.args)
                        : undefined,
                    signal: input.ctx.signal,
                },
            );
            if (!reply.ok) throw new Error(
                `tool ${tool.name} failed with ${reply.status}`
            );
            return JSON.parse(await reply.text()) as McpToolOutput;
        };
    },
    /** Route to a named handler */
    toolRouter = ({ handlers }: {
        handlers: { [name: string]: McpToolRunFn },
    }): McpResolver => async (input) => {
        const handler = handlers[input.name];
        if (!handler)
            throw new McpToolError({ message: `unknown tool ${input.name}` });
        return handler({ args: input.args, ctx: input.ctx });
    };

export {
    toolRouter,
    toolRunner,
};
