import type { Context, MiddlewareHandler } from 'hono';
import type { Mettr } from './client.js';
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
/**
 * Hono middleware: serves the first-party proxy, sends crawls, 404s,
 * exceptions and a sample of response times, and on Workers keeps the
 * isolate alive until the batch is sent. app.use(mettrHono(mettr)).
 */
export declare function mettrHono(mettr: Mettr, options?: HonoOptions): MiddlewareHandler;
