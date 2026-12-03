import type { Finished, ImportedEvent, MettrEvent, Props, Subscription, Visitor } from './types.js';
export declare const VERSION = "0.1.0";
export type MettrOptions = {
    /** The site's secret key (METTR_SECRET_KEY). Keep it on the server. */
    secretKey?: string | undefined;
    /** The site's public key (METTR_PUBLIC_KEY), for the script tag and the proxy. */
    publicKey?: string | undefined;
    /** Where mettr runs (METTR_ENDPOINT), https://mettr.app by default. */
    endpoint?: string | undefined;
    /** Whether anything is sent (METTR_ENABLED); by default only in production. */
    enabled?: boolean | undefined;
    /**
     * The first-party path for the browser script and its events
     * (METTR_PROXY_PATH, _live by default); null serves the script from
     * mettr directly.
     */
    proxyPath?: string | null | undefined;
    /** Milliseconds to wait for mettr before giving up on a batch (3000). */
    timeout?: number | undefined;
    /**
     * Milliseconds events wait to go together (1000). 0 sends only on
     * flush(): what a serverless function does before it ends.
     */
    flushInterval?: number | undefined;
    /** The share of requests whose response time is sent, 0 to 1 (0.05). */
    responseTimeSample?: number | undefined;
    /** User agents sent as crawler visits; mettr names each crawler. */
    crawlerPattern?: RegExp | undefined;
    /**
     * Paths that send nothing at all, such as the health check a platform
     * calls every few seconds: /up by default. A * matches anything.
     */
    ignore?: string[] | undefined;
    /** What the middleware sends on its own. */
    track?: {
        notFound?: boolean;
        exceptions?: boolean;
        crawlers?: boolean;
    } | undefined;
    /** Told of a batch mettr refused or could not take (never its events). */
    onError?: ((error: Error) => void) | undefined;
    /** Another fetch, for tests or an instrumented client. */
    fetch?: typeof fetch | undefined;
    /** Another source of randomness, for tests (the response time sample). */
    random?: (() => number) | undefined;
};
/**
 * mettr's client: collects events and sends them in batches, so a request
 * never waits on mettr. Sending never throws into the app: a failed batch
 * answers false and is told to onError, without its events.
 */
export declare class Mettr {
    readonly secretKey: string | undefined;
    readonly publicKey: string | undefined;
    readonly endpoint: string;
    readonly enabled: boolean;
    readonly proxyPath: string | null;
    readonly timeout: number;
    readonly flushInterval: number;
    readonly responseTimeSample: number;
    readonly crawlerPattern: RegExp;
    readonly ignore: string[];
    readonly track: {
        notFound: boolean;
        exceptions: boolean;
        crawlers: boolean;
    };
    private readonly onError;
    private readonly fetcher;
    private readonly random;
    private buffer;
    private subscriptionBuffer;
    private timer;
    private script;
    constructor(options?: MettrOptions);
    /** A custom event: mettr.event('signup', { plan: 'pro' }, { userId }). */
    event(name: string, props?: Props, visitor?: Visitor): void;
    /** An error: a 404, an exception, anything that broke. */
    error(name: string, props?: Props, visitor?: Visitor): void;
    /**
     * An exception as an error event: its class only, never the message
     * (it may hold what the app's users typed).
     */
    exception(error: unknown, visitor?: Visitor): void;
    /** A payment: an amount in the currency's main unit, negative for a refund. */
    revenue(name: string, amount: number, currency: string, props?: Props, visitor?: Visitor): void;
    /**
     * A crawler's request: the page and the status it got. mettr names the
     * crawler from the user agent and checks it against its network.
     */
    crawl(status: number, visitor: Visitor): void;
    /**
     * Adds an event with what the request knows of the visitor. Nothing is
     * added while mettr is off, for staff, or on a path mettr ignores.
     */
    record(event: MettrEvent, visitor?: Visitor): void;
    /**
     * A subscription of the app's own billing, for MRR when mettr does not
     * read the billing itself (not Stripe, Paddle or Polar). Send it
     * whenever it changes, and every subscription once for the history.
     */
    subscription(subscription: Subscription): void;
    /** Sends what has been collected; what a serverless function awaits before it ends. */
    flush(): Promise<boolean>;
    /** Sends events now, in batches of 100, as mettr's ingest API takes them. */
    send(events: MettrEvent[]): Promise<boolean>;
    /**
     * Sends history (POST /api/v1/import), in batches of 1,000: each event
     * with its time and the source's own id, so a second run adds nothing.
     */
    import(events: ImportedEvent[]): Promise<boolean>;
    /** A change under the traffic chart, from a deploy script or CI. */
    annotation(title: string, options?: {
        url?: string;
        ts?: Date;
    }): Promise<boolean>;
    /** Whether a user agent is a crawler's, as the middleware reads it. */
    isCrawler(userAgent: string | null | undefined): boolean;
    /** Whether a URL or path is one mettr sends nothing for. */
    ignores(url: string | undefined): boolean;
    /**
     * What a framework's middleware calls once the response is known: a
     * crawler's request becomes a crawl, a 404 an error, and a sample of
     * requests sends its response time. mettr's own proxy path sends none.
     */
    finished({ status, ms, route, visitor }: Finished): void;
    /** Whether a URL is under the proxy path. */
    isProxy(url: string | undefined): boolean;
    /**
     * The tag for the page's <head>: the script with the site's public key,
     * through the proxy path when there is one; empty while mettr is off.
     */
    scriptTag(): string;
    /** The script tag's attributes, or null while mettr is off. */
    scriptAttributes(): Record<'src' | 'data-key' | 'data-api', string> | Record<'src' | 'data-key', string> | null;
    /**
     * GET {proxy}/script.js: mettr's browser script from your own domain,
     * fetched once an hour and kept in memory. While mettr cannot be
     * reached the page gets an empty script, tried again in a minute.
     */
    proxyScript(): Promise<{
        status: number;
        headers: Record<string, string>;
        body: string;
    }>;
    /**
     * POST {proxy}/events: the browser script's events, through your own
     * domain. They go on with the secret key, carrying what only your server
     * knows: the visitor's address and browser as they reached you, and the
     * signed-in user. So only what a browser may say passes: the types and
     * fields of the public key, never a time, a user, an address or revenue.
     */
    proxyEvents(raw: string, visitor: Visitor): {
        status: number;
        body: {
            message?: string;
            accepted?: number;
        };
    };
    /**
     * The proxy for fetch runtimes (Bun, Deno, Workers, Hono, Next): the
     * response for a request under the proxy path, or null for any other.
     */
    handleProxy(request: Request, visitor: Visitor): Promise<Response | null>;
    private javascript;
    private fetchScript;
    private schedule;
    private post;
    private request;
}
