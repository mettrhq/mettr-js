import type { Mettr } from './client.js';
import { forwardedFor, visitorIp } from './ip.js';
import type { Visitor } from './types.js';

export type VisitorOptions = {
    /**
     * The address the request came from: the socket's peer, or what the
     * runtime gives (Bun's server.requestIP, Deno's info.remoteAddr). Left
     * out, the first address of X-Forwarded-For is taken, which is right
     * only behind a proxy that sets it (Vercel, Fly, Render, a load balancer).
     */
    relay?: string | undefined;
    userId?: string | undefined;
    staff?: boolean | undefined;
};

/** The visitor as a fetch Request shows them. */
export function visitorFromRequest(request: Request, options: VisitorOptions = {}): Visitor {
    const relay = options.relay ?? forwardedFor(request.headers.get('x-forwarded-for'));
    const ip = visitorIp(relay, request.headers.get('cf-connecting-ip'));
    const userAgent = request.headers.get('user-agent');

    return {
        url: request.url,
        ...(ip === undefined ? {} : { ip }),
        ...(userAgent === null ? {} : { userAgent }),
        ...(options.userId === undefined ? {} : { userId: options.userId }),
        ...(options.staff === undefined ? {} : { staff: options.staff }),
    };
}

type Context = { waitUntil?: (promise: Promise<unknown>) => void } | undefined;

export type Handler<Env, Ctx extends Context> = (request: Request, env: Env, ctx: Ctx) => Response | Promise<Response>;

export type WithMettrOptions<Env, Ctx> = {
    /** The visitor's address, user and staff flag, from the request. */
    visitor?: (request: Request, env: Env, ctx: Ctx) => VisitorOptions | Promise<VisitorOptions>;
    /** The route's pattern, for the response time sample. */
    route?: (request: Request) => string | undefined;
};

/**
 * Wraps a fetch handler (Bun.serve, Deno.serve, a Cloudflare Worker): serves
 * the proxy, sends crawls, 404s, exceptions and a sample of response times,
 * and keeps the runtime alive until the batch is sent (ctx.waitUntil when
 * there is one).
 */
export function withMettr<Env = unknown, Ctx extends Context = Context>(
    mettr: Mettr,
    handler: Handler<Env, Ctx>,
    options: WithMettrOptions<Env, Ctx> = {},
): Handler<Env, Ctx> {
    return async (request, env, ctx) => {
        const started = performance.now();
        const visitor = visitorFromRequest(request, (await options.visitor?.(request, env, ctx)) ?? {});
        const proxied = await mettr.handleProxy(request, visitor);

        if (proxied !== null) {
            settle(mettr, ctx);

            return proxied;
        }

        try {
            const response = await handler(request, env, ctx);
            mettr.finished({
                status: response.status,
                ms: performance.now() - started,
                route: options.route?.(request),
                visitor,
            });

            return response;
        } catch (error) {
            mettr.exception(error, visitor);
            mettr.finished({ status: 500, ms: performance.now() - started, route: options.route?.(request), visitor });

            throw error;
        } finally {
            settle(mettr, ctx);
        }
    };
}

/** Keeps a runtime that freezes after the response alive until the batch is sent. */
export function settle(mettr: Mettr, ctx: Context): void {
    if (ctx?.waitUntil !== undefined) {
        ctx.waitUntil(mettr.flush());
    }
}
