import { forwardedFor, visitorIp } from '@mettr/node';
import { headers } from 'next/headers';
import { after } from 'next/server';
import { getMettr, URL_HEADER } from './shared.js';
function visitorFrom(source, url, extra) {
    const ip = visitorIp(forwardedFor(source.get('x-forwarded-for')), source.get('cf-connecting-ip'));
    const userAgent = source.get('user-agent');
    return {
        ...(url === undefined ? {} : { url }),
        ...(ip === undefined ? {} : { ip }),
        ...(userAgent === null ? {} : { userAgent }),
        ...extra,
    };
}
async function current(extra) {
    const list = await headers();
    return visitorFrom(list, list.get(URL_HEADER) ?? undefined, extra);
}
function later() {
    const mettr = getMettr();
    after(() => mettr.flush());
}
/** A custom event: await track('signup', { plan: 'pro' }, { userId }). */
export async function track(name, props, visitor = {}) {
    getMettr().event(name, props, await current(visitor));
    later();
}
/** An error the app caught itself. */
export async function trackError(name, props, visitor = {}) {
    getMettr().error(name, props, await current(visitor));
    later();
}
/** A payment: an amount in the currency's main unit, negative for a refund. */
export async function trackRevenue(name, amount, currency, props, visitor = {}) {
    getMettr().revenue(name, amount, currency, props, await current(visitor));
    later();
}
/** A subscription of your own billing, as it is now (for MRR). */
export function trackSubscription(subscription) {
    getMettr().subscription(subscription);
    later();
}
/**
 * For app/not-found.tsx: a person's 404 as an error event. A crawler's is
 * left out (the middleware sent its visit already).
 */
export async function reportNotFound(visitor = {}) {
    const mettr = getMettr();
    const seen = await current(visitor);
    if (!mettr.isCrawler(seen.userAgent) && mettr.track.notFound) {
        mettr.error('404', undefined, seen);
        later();
    }
}
/**
 * instrumentation.ts: export { onRequestError } from '@mettr/next/server'.
 * An error of a page, route or action, by its class (never its message).
 */
export const onRequestError = async (error, request) => {
    const mettr = getMettr();
    const source = {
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
