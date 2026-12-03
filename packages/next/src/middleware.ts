import { isMcpRequest, visitorFromRequest } from '@mettr/node';
import { type NextFetchEvent, type NextRequest, NextResponse } from 'next/server';
import { getMettr, URL_HEADER } from './shared.js';

type Result = Response | NextResponse | null | undefined | void;

export type Middleware = (request: NextRequest, event: NextFetchEvent) => Result | Promise<Result>;

export type MettrMiddlewareOptions = {
    /** The signed-in user's id, as the request shows it (a session cookie, a token). */
    user?: (request: NextRequest) => string | undefined | Promise<string | undefined>;
    /** Whether the request is staff's: nothing of theirs is sent. */
    staff?: (request: NextRequest) => boolean | Promise<boolean>;
};

/**
 * Next's middleware (proxy.ts from Next 16, middleware.ts before): serves
 * mettr's script and events from your own domain, sends a crawler's visit,
 * and hands the page the request's URL. Wraps your own middleware, if any.
 *
 * Middleware runs before the page, so a crawler's visit carries the status
 * your middleware answered (a redirect), or 200: a crawl that ends in a 404
 * is still sent as 200. Next gives middleware no way to see the page's.
 */
export function withMettr(middleware?: Middleware, options: MettrMiddlewareOptions = {}) {
    return async (request: NextRequest, event: NextFetchEvent): Promise<Response> => {
        const mettr = getMettr();
        const visitor = visitorFromRequest(request, {
            userId: await options.user?.(request),
            staff: await options.staff?.(request),
        });
        const proxied = await mettr.handleProxy(request, visitor);

        if (proxied !== null) {
            event.waitUntil(mettr.flush());

            return proxied;
        }

        const headers = new Headers(request.headers);
        headers.set(URL_HEADER, request.url);

        const answered = (await middleware?.(request, event)) ?? null;
        const response = answered ?? NextResponse.next({ request: { headers } });

        // An MCP client's request is no page: its calls are withMcp's (@mettr/next/server).
        if (mettr.isCrawler(visitor.userAgent) && !isMcpRequest(request)) {
            // NextResponse.next() and a rewrite carry the page on: its status is unknown.
            const passes = answered === null || answered.headers.has('x-middleware-next') || answered.headers.has('x-middleware-rewrite');

            mettr.crawl(passes ? 200 : answered.status, visitor);
            event.waitUntil(mettr.flush());
        }

        return response;
    };
}

/** The matcher for config: every page, not Next's own files. */
export const matcher = ['/((?!_next/static|_next/image|favicon.ico).*)'];
