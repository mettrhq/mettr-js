import { readBody, visitorFromNode } from './node-http.js';
function visitor(request, options) {
    // req.ip honours Express's "trust proxy" setting.
    return visitorFromNode(request, request.ip, options.user?.(request), options.staff?.(request));
}
/**
 * Express (and Connect) middleware: serves the first-party proxy, and sends
 * crawls, 404s and a sample of response times once each response finishes.
 * Put it after the session and auth middleware, so events carry the user.
 */
export function mettrMiddleware(mettr, options = {}) {
    return (request, response, next) => {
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
export function mettrErrorHandler(mettr, options = {}) {
    return (error, request, _response, next) => {
        mettr.exception(error, visitor(request, options));
        next(error);
    };
}
