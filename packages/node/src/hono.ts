import type { Context, MiddlewareHandler } from 'hono';
import type { Mettr } from './client.js';
import { settle, visitorFromRequest } from './fetch.js';

export type HonoOptions = {
    /**
     * The address the request came from, such as getConnInfo(c).remote.address
     * on Node or Bun. Left out, the first address of X-Forwarded-For.
     */
    relay?: (c: Context) => string | undefined;
    /** The signed-in user's id. */
    user?: (c: Context) => string | undefined | Promise<string | undefined>;
    /** Whether the request is staff's: nothing of theirs is sent. */
    staff?: (c: Context) => boolean | Promise<boolean>;
};

function executionContext(c: Context): { waitUntil: (promise: Promise<unknown>) => void } | undefined {
    try {
        return c.executionCtx;
    } catch {
        // Hono throws when the runtime has none (Node, Bun).
        return undefined;
    }
}

/**
 * Hono middleware: serves the first-party proxy, sends crawls, 404s,
 * exceptions and a sample of response times, and on Workers keeps the
 * isolate alive until the batch is sent. app.use(mettrHono(mettr)).
 */
export function mettrHono(mettr: Mettr, options: HonoOptions = {}): MiddlewareHandler {
    return async (c, next) => {
        const started = performance.now();
        const visitor = async () =>
            visitorFromRequest(c.req.raw, {
                relay: options.relay?.(c),
                userId: await options.user?.(c),
                staff: await options.staff?.(c),
            });

        const proxied = await mettr.handleProxy(c.req.raw, await visitor());

        if (proxied !== null) {
            settle(mettr, executionContext(c));

            return proxied;
        }

        await next();

        const seen = await visitor();

        if (c.error !== undefined) {
            mettr.exception(c.error, seen);
        }

        const route = c.req.matchedRoutes.filter((matched) => matched.method !== 'ALL').at(-1)?.path;

        mettr.finished({ status: c.res.status, ms: performance.now() - started, route, visitor: seen });
        settle(mettr, executionContext(c));

        return undefined;
    };
}
