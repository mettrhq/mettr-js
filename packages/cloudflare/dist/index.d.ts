/**
 * mettr in front of any site on Cloudflare: a Worker on the site's routes
 * that passes each request to the origin as it was, and sends what only a
 * server sees (crawlers' visits with the status the origin answered, 404s,
 * response times), serves the browser script from the site's own domain,
 * and adds its tag to HTML pages. Nothing on the site changes.
 */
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
type Context = {
    waitUntil(promise: Promise<unknown>): void;
};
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
/** The Worker's fetch handler: export default { fetch: mettrWorker() }. */
export declare function mettrWorker<Env extends MettrEnv>(options?: WorkerOptions<Env>): (request: Request, env: Env, ctx: Context) => Promise<Response>;
declare const _default: {
    fetch: (request: Request, env: MettrEnv, ctx: Context) => Promise<Response>;
};
export default _default;
