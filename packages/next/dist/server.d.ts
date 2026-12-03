import { type Props, type Subscription } from '@mettr/node';
import type { Instrumentation } from 'next';
/**
 * The app's own events from the server (server actions, route handlers,
 * server components), with the visitor as the request shows them. Each is
 * sent after the response, through after().
 */
export type ServerVisitor = {
    userId?: string;
    staff?: boolean;
};
/** A custom event: await track('signup', { plan: 'pro' }, { userId }). */
export declare function track(name: string, props?: Props, visitor?: ServerVisitor): Promise<void>;
/** An error the app caught itself. */
export declare function trackError(name: string, props?: Props, visitor?: ServerVisitor): Promise<void>;
/** A payment: an amount in the currency's main unit, negative for a refund. */
export declare function trackRevenue(name: string, amount: number, currency: string, props?: Props, visitor?: ServerVisitor): Promise<void>;
/** A subscription of your own billing, as it is now (for MRR). */
export declare function trackSubscription(subscription: Subscription): void;
/**
 * For app/not-found.tsx: a person's 404 as an error event. A crawler's is
 * left out (the middleware sent its visit already).
 */
export declare function reportNotFound(visitor?: ServerVisitor): Promise<void>;
/**
 * instrumentation.ts: export { onRequestError } from '@mettr/next/server'.
 * An error of a page, route or action, by its class (never its message).
 */
export declare const onRequestError: Instrumentation.onRequestError;
