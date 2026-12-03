import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Mettr } from './client.js';
/** What the middleware reads of Express's request, without needing its types. */
export type ExpressRequest = IncomingMessage & {
    ip?: string | undefined;
    originalUrl?: string;
    baseUrl?: string;
    body?: unknown;
    route?: {
        path?: unknown;
    };
};
type Next = (error?: unknown) => void;
export type ExpressOptions = {
    /** The signed-in user's id (req.user?.id with Passport), read as the response finishes. */
    user?: (request: ExpressRequest) => string | undefined;
    /** Whether the request is staff's: nothing of theirs is sent. */
    staff?: (request: ExpressRequest) => boolean;
};
/**
 * Express (and Connect) middleware: serves the first-party proxy, and sends
 * crawls, 404s and a sample of response times once each response finishes.
 * Put it after the session and auth middleware, so events carry the user.
 */
export declare function mettrMiddleware(mettr: Mettr, options?: ExpressOptions): (request: ExpressRequest, response: ServerResponse, next: Next) => void;
/**
 * Express's error handler: the exception's class as an error event, then on
 * to the app's own handler. Put it after the routes.
 */
export declare function mettrErrorHandler(mettr: Mettr, options?: ExpressOptions): (error: unknown, request: ExpressRequest, _response: ServerResponse, next: Next) => void;
export {};
