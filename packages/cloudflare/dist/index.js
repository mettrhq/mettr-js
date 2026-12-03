/**
 * mettr in front of any site on Cloudflare: a Worker on the site's routes
 * that passes each request to the origin as it was, and sends what only a
 * server sees (crawlers' visits with the status the origin answered, 404s,
 * response times), serves the browser script from the site's own domain,
 * and adds its tag to HTML pages. Nothing on the site changes.
 */
import { Mettr } from '@mettr/node';
const ASSET = /\.(?:avif|css|eot|gif|ico|jpe?g|js|json|map|mjs|mp3|mp4|ogg|otf|pdf|png|svg|ttf|txt|wasm|webm|webmanifest|webp|woff2?|xml|zip)$/i;
let cached;
/** One client an isolate, made again when the Worker's settings change. */
function client(env) {
    const key = JSON.stringify([env.METTR_SECRET_KEY, env.METTR_PUBLIC_KEY, env.METTR_ENDPOINT, env.METTR_PROXY_PATH, env.METTR_IGNORE]);
    if (cached?.key !== key) {
        cached = {
            key,
            mettr: new Mettr({
                secretKey: env.METTR_SECRET_KEY,
                publicKey: env.METTR_PUBLIC_KEY,
                endpoint: env.METTR_ENDPOINT,
                proxyPath: env.METTR_PROXY_PATH,
                ignore: env.METTR_IGNORE?.split(',').map((path) => path.trim()).filter(Boolean),
                // A Worker is on wherever it is deployed with a key.
                enabled: Boolean(env.METTR_SECRET_KEY || env.METTR_PUBLIC_KEY),
                // An isolate may stop once the response is sent: waitUntil sends.
                flushInterval: 0,
            }),
        };
    }
    return cached.mettr;
}
/**
 * The visitor: Cloudflare puts the visitor's own address in
 * CF-Connecting-IP, and a Worker's request always came through Cloudflare.
 */
function visitor(request, env, options) {
    const ip = request.headers.get('cf-connecting-ip');
    const userAgent = request.headers.get('user-agent');
    const userId = options.user?.(request, env);
    return {
        url: request.url,
        ...(ip === null ? {} : { ip }),
        ...(userAgent === null ? {} : { userAgent }),
        ...(userId === undefined ? {} : { userId }),
        staff: options.staff?.(request, env) ?? false,
    };
}
/** Adds the script tag to an HTML page's <head>, as Cloudflare streams it. */
function inject(mettr, response) {
    const Rewriter = globalThis.HTMLRewriter;
    const tag = mettr.scriptTag();
    if (Rewriter === undefined || tag === '' || !response.ok || !(response.headers.get('content-type') ?? '').includes('text/html')) {
        return response;
    }
    return new Rewriter()
        .on('head', {
        element(element) {
            element.append(tag, { html: true });
        },
    })
        .transform(response);
}
/** The Worker's fetch handler: export default { fetch: mettrWorker() }. */
export function mettrWorker(options = {}) {
    return async (request, env, ctx) => {
        const mettr = client(env);
        const seen = visitor(request, env, options);
        const proxied = await mettr.handleProxy(request, seen);
        if (proxied !== null) {
            ctx.waitUntil(mettr.flush());
            return proxied;
        }
        const started = Date.now();
        const response = await (options.origin?.(request, env, ctx) ?? fetch(request));
        if (options.assets === true || !ASSET.test(new URL(request.url).pathname)) {
            mettr.finished({ status: response.status, ms: Date.now() - started, visitor: seen });
            ctx.waitUntil(mettr.flush());
        }
        return env.METTR_INJECT === 'false' ? response : inject(mettr, response);
    };
}
export default { fetch: mettrWorker() };
