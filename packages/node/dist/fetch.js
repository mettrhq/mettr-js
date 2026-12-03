import { forwardedFor, visitorIp } from './ip.js';
/** The visitor as a fetch Request shows them. */
export function visitorFromRequest(request, options = {}) {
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
/**
 * Wraps a fetch handler (Bun.serve, Deno.serve, a Cloudflare Worker): serves
 * the proxy, sends crawls, 404s, exceptions and a sample of response times,
 * and keeps the runtime alive until the batch is sent (ctx.waitUntil when
 * there is one).
 */
export function withMettr(mettr, handler, options = {}) {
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
        }
        catch (error) {
            mettr.exception(error, visitor);
            mettr.finished({ status: 500, ms: performance.now() - started, route: options.route?.(request), visitor });
            throw error;
        }
        finally {
            settle(mettr, ctx);
        }
    };
}
/** Keeps a runtime that freezes after the response alive until the batch is sent. */
export function settle(mettr, ctx) {
    if (ctx?.waitUntil !== undefined) {
        ctx.waitUntil(mettr.flush());
    }
}
