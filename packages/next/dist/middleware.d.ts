import { type NextFetchEvent, type NextRequest, NextResponse } from 'next/server';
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
export declare function withMettr(middleware?: Middleware, options?: MettrMiddlewareOptions): (request: NextRequest, event: NextFetchEvent) => Promise<Response>;
/** The matcher for config: every page, not Next's own files. */
export declare const matcher: string[];
export {};
