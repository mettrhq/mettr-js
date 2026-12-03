import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Mettr } from './client.js';
import { readBody, visitorFromNode } from './node-http.js';

/** What the middleware reads of Express's request, without needing its types. */
export type ExpressRequest = IncomingMessage & {
    ip?: string | undefined;
    originalUrl?: string;
    baseUrl?: string;
    body?: unknown;
    route?: { path?: unknown };
};

type Next = (error?: unknown) => void;

export type ExpressOptions = {
    /** The signed-in user's id (req.user?.id with Passport), read as the response finishes. */
    user?: (request: ExpressRequest) => string | undefined;
    /** Whether the request is staff's: nothing of theirs is sent. */
    staff?: (request: ExpressRequest) => boolean;
};

function visitor(request: ExpressRequest, options: ExpressOptions) {
    // req.ip honours Express's "trust proxy" setting.
    return visitorFromNode(request, request.ip, options.user?.(request), options.staff?.(request));
}

/**
 * Express (and Connect) middleware: serves the first-party proxy, and sends
 * crawls, 404s and a sample of response times once each response finishes.
 * Put it after the session and auth middleware, so events carry the user.
 */
export function mettrMiddleware(mettr: Mettr, options: ExpressOptions = {}) {
    return (request: ExpressRequest, response: ServerResponse, next: Next): void => {
        const started = performance.now();
        const path = (request.originalUrl ?? request.url ?? '/').split('?')[0];

        if (mettr.proxyPath !== null && request.method === 'GET' && path === `/${mettr.proxyPath}/script.js`) {
            void mettr.proxyScript().then((script) => {
                response.writeHead(script.status, script.headers).end(script.body);
            });

            return;
        }

        if (mettr.proxyPath !== null && request.method === 'POST' && path === `/${mettr.proxyPath}/events`) {
            // Read before the body: once it is, the socket may be gone.
            const seen = visitor(request, options);

            void readBody(request).then((raw) => {
                const result = mettr.proxyEvents(raw, seen);
                response.writeHead(result.status, { 'Content-Type': 'application/json' }).end(JSON.stringify(result.body));
            });

            return;
        }

        response.on('finish', () => {
            const route = typeof request.route?.path === 'string' ? `${request.baseUrl ?? ''}${request.route.path}` : undefined;

            mettr.finished({
                status: response.statusCode,
                ms: performance.now() - started,
                route,
                visitor: visitor(request, options),
            });
        });

        next();
    };
}

/**
 * Express's error handler: the exception's class as an error event, then on
 * to the app's own handler. Put it after the routes.
 */
export function mettrErrorHandler(mettr: Mettr, options: ExpressOptions = {}) {
    return (error: unknown, request: ExpressRequest, _response: ServerResponse, next: Next): void => {
        mettr.exception(error, visitor(request, options));
        next(error);
    };
}
