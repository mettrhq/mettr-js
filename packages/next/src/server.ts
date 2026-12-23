import { forwardedFor, type Props, type Subscription, type Visitor, visitorIp, visitorPlace } from '@mettr/node';
import { withMcp as trackFetch, type WithMcpOptions } from '@mettr/node/mcp';
import type { Instrumentation } from 'next';
import { headers } from 'next/headers';
import { after } from 'next/server';
import { getMettr, URL_HEADER } from './shared.js';

/**
 * The app's own events from the server (server actions, route handlers,
 * server components), with the visitor as the request shows them. Each is
 * sent after the response, through after().
 */

export type ServerVisitor = { userId?: string; staff?: boolean };

type HeaderSource = { get(name: string): string | null };

function visitorFrom(source: HeaderSource, url: string | undefined, extra: ServerVisitor): Visitor {
    const relay = forwardedFor(source.get('x-forwarded-for'));
    const ip = visitorIp(relay, source.get('cf-connecting-ip'));
    const place = visitorPlace(relay, (name) => source.get(name));
    const userAgent = source.get('user-agent');
    // The page they came from, sent with errors alone (a 404's tells a
    // broken link on the site from a scanner's guess).
    const referrer = source.get('referer');

    return {
        ...(url === undefined ? {} : { url }),
        ...(ip === undefined ? {} : { ip }),
        ...(place === undefined ? {} : { place }),
        ...(userAgent === null ? {} : { userAgent }),
        ...(referrer === null ? {} : { referrer }),
        ...extra,
    };
}

async function current(extra: ServerVisitor): Promise<Visitor> {
    const list = await headers();

    return visitorFrom(list, list.get(URL_HEADER) ?? undefined, extra);
}

function later(): void {
    const mettr = getMettr();

    after(() => mettr.flush());
}

/** A custom event: await track('signup', { plan: 'pro' }, { userId }). */
export async function track(name: string, props?: Props, visitor: ServerVisitor = {}): Promise<void> {
    getMettr().event(name, props, await current(visitor));
    later();
}

/** An error the app caught itself. */
export async function trackError(name: string, props?: Props, visitor: ServerVisitor = {}): Promise<void> {
    getMettr().error(name, props, await current(visitor));
    later();
}

/** A payment: an amount in the currency's main unit, negative for a refund. */
export async function trackRevenue(name: string, amount: number, currency: string, props?: Props, visitor: ServerVisitor = {}): Promise<void> {
    getMettr().revenue(name, amount, currency, props, await current(visitor));
    later();
}

/** A subscription of your own billing, as it is now (for MRR). */
export function trackSubscription(subscription: Subscription): void {
    getMettr().subscription(subscription);
    later();
}

/**
 * For app/not-found.tsx: a person's 404 as an error event. A crawler's is
 * left out (the middleware sent its visit already).
 */
export async function reportNotFound(visitor: ServerVisitor = {}): Promise<void> {
    const mettr = getMettr();
    const seen = await current(visitor);

    if (!mettr.isCrawler(seen.userAgent) && mettr.track.notFound) {
        mettr.error('404', undefined, seen);
        later();
    }
}

/**
 * A route handler that answers MCP (app/mcp/route.ts, mcp-handler's), its
 * calls counted and sent after the response through after():
 *
 *     export const POST = withMcp(handler, { userId: (request) => ... });
 *
 * Wrap it outside the handler's auth, so the 401 that sends a client to
 * sign in is counted too. See @mettr/node/mcp's withMcp.
 */
export function withMcp<Rest extends unknown[]>(
    handler: (request: Request, ...rest: Rest) => Response | Promise<Response>,
    options: Omit<WithMcpOptions, 'waitUntil'> = {},
): (request: Request, ...rest: Rest) => Promise<Response> {
    let wrapped: ((request: Request, ...rest: Rest) => Promise<Response>) | undefined;

    return (request, ...rest) => {
        // Made on the first request, once the environment is read.
        wrapped ??= trackFetch(getMettr(), handler, { ...options, waitUntil: (promise) => after(() => promise) });

        return wrapped(request, ...rest);
    };
}

/**
 * instrumentation.ts: export { onRequestError } from '@mettr/next/server'.
 * An error of a page, route or action, by its class (never its message).
 */
export const onRequestError: Instrumentation.onRequestError = async (error, request) => {
    const mettr = getMettr();
    const source: HeaderSource = {
        get: (name) => {
            const value = request.headers[name];

            return (Array.isArray(value) ? value[0] : value) ?? null;
        },
    };
    const host = source.get('x-forwarded-host') ?? source.get('host');
    const proto = source.get('x-forwarded-proto') ?? 'https';
    const url = host === null ? request.path : `${proto}://${host}${request.path}`;

    mettr.exception(error, visitorFrom(source, url, {}));
    await mettr.flush();
};
