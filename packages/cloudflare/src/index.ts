/**
 * mettr in front of any site on Cloudflare: a Worker on the site's routes
 * that passes each request to the origin as it was, and sends what only a
 * server sees (crawlers' visits with the status the origin answered, 404s,
 * server errors, response times with how the cache answered), serves the browser script from the site's own domain,
 * and adds its tag to HTML pages. Nothing on the site changes.
 */

import { cloudflarePlace, isMcpRequest, Mettr, RESPONSE_TIME_SAMPLE, type Visitor } from '@mettr/node';

/** For `origin`: hands the visitor's place to an app that sends its own events. */
export { withPlace } from '@mettr/node';

export type MettrEnv = {
    METTR_SECRET_KEY?: string;
    METTR_PUBLIC_KEY?: string;
    METTR_ENDPOINT?: string;
    METTR_PROXY_PATH?: string;
    /** "false" leaves the pages as they are (the site has the tag already). */
    METTR_INJECT?: string;
    /** Paths that send nothing, comma separated (/up by default). */
    METTR_IGNORE?: string;
};

type Context = { waitUntil(promise: Promise<unknown>): void };

export type WorkerOptions<Env> = {
    /** Whom the request is for, when the site's cookie says so. */
    user?: (request: Request, env: Env) => string | undefined;
    /** Whether the request is staff's: nothing of theirs is sent. */
    staff?: (request: Request, env: Env) => boolean;
    /** Send assets' crawls and timings too (images, scripts, fonts); off by default. */
    assets?: boolean;
    /** Where the request goes on to; the origin by default. */
    origin?: (request: Request, env: Env, ctx: Context) => Promise<Response>;
};

const ASSET = /\.(?:avif|css|eot|gif|ico|jpe?g|js|json|map|mjs|mp3|mp4|ogg|otf|pdf|png|svg|ttf|txt|wasm|webm|webmanifest|webp|woff2?|xml|zip)$/i;

type Rewriter = {
    on(selector: string, handlers: { element(element: { append(content: string, options: { html: boolean }): void }): void }): Rewriter;
    transform(response: Response): Response;
};

let cached: { key: string; mettr: Mettr } | undefined;

/** One client an isolate, made again when the Worker's settings change. */
function client(env: MettrEnv): Mettr {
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
                // The Worker sends its own, with how the cache answered (timed).
                responseTimeSample: 0,
            }),
        };
    }

    return cached.mettr;
}

/**
 * The visitor: Cloudflare puts the visitor's own address in
 * CF-Connecting-IP, and a Worker's request always came through Cloudflare,
 * which says where they are too (request.cf).
 */
function visitor<Env>(request: Request, env: Env, options: WorkerOptions<Env>): Visitor {
    const ip = request.headers.get('cf-connecting-ip');
    const userAgent = request.headers.get('user-agent');
    const referrer = request.headers.get('referer');
    const place = cloudflarePlace(request);
    const userId = options.user?.(request, env);

    return {
        url: request.url,
        ...(ip === null ? {} : { ip }),
        ...(userAgent === null ? {} : { userAgent }),
        ...(place === undefined ? {} : { place }),
        // Sent with errors alone: a 404's tells a broken link from a guess.
        ...(referrer === null ? {} : { referrer }),
        ...(userId === undefined ? {} : { userId }),
        staff: options.staff?.(request, env) ?? false,
    };
}

/**
 * A sample of requests sends how long the answer took, how Cloudflare's
 * cache answered (CF-Cache-Status) and from which data center. No route:
 * only the app knows it.
 */
function timed(mettr: Mettr, request: Request, response: Response, ms: number, seen: Visitor): void {
    if (Math.random() >= RESPONSE_TIME_SAMPLE) {
        return;
    }

    const cache = response.headers.get('cf-cache-status');
    const colo = (request as { cf?: { colo?: string } }).cf?.colo;

    mettr.event(
        'response_time',
        {
            ms,
            status: response.status,
            ...(cache === null ? {} : { cache: cache.toLowerCase() }),
            ...(colo === undefined ? {} : { colo }),
        },
        seen,
    );
}

/** Adds the script tag to an HTML page's <head>, as Cloudflare streams it. */
function inject(mettr: Mettr, response: Response): Response {
    const Rewriter = (globalThis as { HTMLRewriter?: new () => Rewriter }).HTMLRewriter;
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
export function mettrWorker<Env extends MettrEnv>(options: WorkerOptions<Env> = {}) {
    return async (request: Request, env: Env, ctx: Context): Promise<Response> => {
        const mettr = client(env);
        const seen = visitor(request, env, options);
        const proxied = await mettr.handleProxy(request, seen);

        if (proxied !== null) {
            ctx.waitUntil(mettr.flush());

            return proxied;
        }

        const started = Date.now();
        const response = await (options.origin?.(request, env, ctx) ?? fetch(request));

        // An MCP client's request is no page: the origin's SDK counts its calls.
        if ((options.assets === true || !ASSET.test(new URL(request.url).pathname)) && !isMcpRequest(request)) {
            const ms = Date.now() - started;
            mettr.finished({ status: response.status, ms, visitor: seen });

            // A crawler's says its status itself.
            if (response.status >= 500 && !mettr.isCrawler(seen.userAgent)) {
                mettr.error('server_error', { status: response.status }, seen);
            }

            timed(mettr, request, response, ms, seen);
            ctx.waitUntil(mettr.flush());
        }

        return env.METTR_INJECT === 'false' ? response : inject(mettr, response);
    };
}

export default { fetch: mettrWorker() };
