import type { Mettr } from './client.js';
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
export declare function visitorFromRequest(request: Request, options?: VisitorOptions): Visitor;
type Context = {
    waitUntil?: (promise: Promise<unknown>) => void;
} | undefined;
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
export declare function withMettr<Env = unknown, Ctx extends Context = Context>(mettr: Mettr, handler: Handler<Env, Ctx>, options?: WithMettrOptions<Env, Ctx>): Handler<Env, Ctx>;
/** Keeps a runtime that freezes after the response alive until the batch is sent. */
export declare function settle(mettr: Mettr, ctx: Context): void;
export {};
