import {
    CRAWLER_PATTERN,
    DEFAULT_ENDPOINT,
    LIMITS,
    PATHS,
    PROXY,
    RESPONSE_TIME_SAMPLE,
    TIMEOUT_MS,
} from './contract.js';
import type { Finished, ImportedEvent, MettrEvent, Props, Subscription, Visitor } from './types.js';

export const VERSION = '0.2.4';

/** The longest referrer mettr takes: a longer one is left out. */
export const MAX_REFERRER = 8000;

/**
 * An error's referrer as mettr takes it: the visitor's, unless the event
 * names its own; none for an empty one or one too long. mettr strips its
 * secrets before it keeps it.
 */
function errorReferrer(event: MettrEvent, visitor: Visitor): string | undefined {
    const referrer = event.referrer ?? (event.type === 'error' ? visitor.referrer : undefined);

    return referrer === undefined || referrer === '' || referrer.length > MAX_REFERRER ? undefined : referrer;
}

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
    track?: { notFound?: boolean; exceptions?: boolean; crawlers?: boolean } | undefined;
    /** Told of a batch mettr refused or could not take (never its events). */
    onError?: ((error: Error) => void) | undefined;
    /** Another fetch, for tests or an instrumented client. */
    fetch?: typeof fetch | undefined;
    /** Another source of randomness, for tests (the response time sample). */
    random?: (() => number) | undefined;
};

type Env = Record<string, string | undefined>;

function env(): Env {
    const process = (globalThis as { process?: { env?: Env } }).process;

    return process?.env ?? {};
}

function flag(value: string | undefined): boolean | undefined {
    return value === undefined || value === '' ? undefined : ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

function chunk<T>(items: T[], size: number): T[][] {
    const chunks: T[][] = [];

    for (let index = 0; index < items.length; index += size) {
        chunks.push(items.slice(index, index + size));
    }

    return chunks;
}

function moment(date: Date | undefined): string | undefined {
    return date === undefined ? undefined : `${date.toISOString().slice(0, 19)}Z`;
}

/** Drops the keys whose value is undefined, as JSON would, but visibly. */
function defined<T extends Record<string, unknown>>(value: T): { [K in keyof T]: Exclude<T[K], undefined> } {
    return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as {
        [K in keyof T]: Exclude<T[K], undefined>;
    };
}

function escape(value: string): string {
    return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

/** A URL's or a path's path, without its query. */
function pathOf(url: string): string {
    return url.startsWith('/') ? url.split(/[?#]/)[0]! : new URL(url, 'http://localhost').pathname;
}

/** How many MCP servers' paths are noted at most. */
const MCP_PATHS = 100;

/**
 * mettr's client: collects events and sends them in batches, so a request
 * never waits on mettr. Sending never throws into the app: a failed batch
 * answers false and is told to onError, without its events.
 */
export class Mettr {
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
    readonly track: { notFound: boolean; exceptions: boolean; crawlers: boolean };

    private readonly onError: ((error: Error) => void) | undefined;
    private readonly fetcher: typeof fetch;
    private readonly random: () => number;
    private buffer: MettrEvent[] = [];
    private subscriptionBuffer: Record<string, unknown>[] = [];
    private timer: ReturnType<typeof setTimeout> | undefined;
    private script: { body: string; until: number } | undefined;
    private readonly mcpPaths = new Set<string>();

    constructor(options: MettrOptions = {}) {
        const vars = env();
        const proxy = options.proxyPath === undefined ? (vars.METTR_PROXY_PATH ?? PROXY.path) : options.proxyPath;

        this.secretKey = options.secretKey ?? vars.METTR_SECRET_KEY;
        this.publicKey = options.publicKey ?? vars.METTR_PUBLIC_KEY;
        this.endpoint = (options.endpoint ?? vars.METTR_ENDPOINT ?? DEFAULT_ENDPOINT).replace(/\/+$/, '');
        this.enabled = options.enabled ?? flag(vars.METTR_ENABLED) ?? vars.NODE_ENV === 'production';
        this.proxyPath = proxy === null || proxy === '' ? null : proxy.replace(/^\/+|\/+$/g, '');
        this.timeout = options.timeout ?? TIMEOUT_MS;
        this.flushInterval = options.flushInterval ?? 1000;
        this.responseTimeSample = options.responseTimeSample ?? RESPONSE_TIME_SAMPLE;
        this.crawlerPattern = options.crawlerPattern ?? CRAWLER_PATTERN;
        this.ignore = options.ignore ?? ['/up'];
        this.track = { notFound: true, exceptions: true, crawlers: true, ...options.track };
        this.onError = options.onError;
        this.fetcher = options.fetch ?? ((input, init) => fetch(input, init));
        this.random = options.random ?? Math.random;
    }

    /**
     * The signature of a signed-in user's id, for the browser script's
     * data-user-sig (or identify() in @mettr/browser): HMAC-SHA256 of the
     * id, keyed with the SHA-256 of the secret key, in lower-case hex.
     * mettr takes a user id from a browser only with it. Null without a
     * secret key.
     */
    async userSignature(userId: string): Promise<string | null> {
        if (this.secretKey === undefined || this.secretKey === '') {
            return null;
        }

        const encoder = new TextEncoder();
        const hex = (bytes: ArrayBuffer): string =>
            Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
        const keyHash = hex(await crypto.subtle.digest('SHA-256', encoder.encode(this.secretKey)));
        const key = await crypto.subtle.importKey('raw', encoder.encode(keyHash), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);

        return hex(await crypto.subtle.sign('HMAC', key, encoder.encode(userId)));
    }

    /** A custom event: mettr.event('signup', { plan: 'pro' }, { userId }). */
    event(name: string, props?: Props, visitor?: Visitor): void {
        this.record({ type: 'event', name, ...(props === undefined ? {} : { props }) }, visitor);
    }

    /** An error: a 404, an exception, anything that broke. */
    error(name: string, props?: Props, visitor?: Visitor): void {
        this.record({ type: 'error', name, ...(props === undefined ? {} : { props }) }, visitor);
    }

    /**
     * An exception as an error event: its class only, never the message
     * (it may hold what the app's users typed).
     */
    exception(error: unknown, visitor?: Visitor): void {
        // A client's error (a 404, a body too large, a bad request) is the
        // request's fault, not the app's: frameworks raise those with a
        // status under 500, and they are not reported.
        const status = (error as { status?: unknown; statusCode?: unknown } | null)?.statusCode ?? (error as { status?: unknown } | null)?.status;

        if (!this.track.exceptions || (typeof status === 'number' && status < 500)) {
            return;
        }

        const name = error instanceof Error ? error.constructor.name : typeof error;

        this.error('exception', { class: name === 'Error' && error instanceof Error ? error.name : name }, visitor);
    }

    /** A payment: an amount in the currency's main unit, negative for a refund. */
    revenue(name: string, amount: number, currency: string, props?: Props, visitor?: Visitor): void {
        this.record(
            { type: 'revenue', name, revenue: { amount, currency }, ...(props === undefined ? {} : { props }) },
            visitor,
        );
    }

    /**
     * A crawler's request: the page and the status it got. mettr names the
     * crawler from the user agent and checks it against its network.
     */
    crawl(status: number, visitor: Visitor): void {
        this.record({ type: 'crawl', props: { status } }, visitor);
    }

    /**
     * Adds an event with what the request knows of the visitor. Nothing is
     * added while mettr is off, for staff, or on a path mettr ignores.
     */
    record(event: MettrEvent, visitor: Visitor = {}): void {
        if (!this.enabled || visitor.staff === true || this.ignores(visitor.url)) {
            return;
        }

        this.buffer.push(
            defined({
                ...event,
                // An event that says its own address keeps it, even none.
                url: 'url' in event ? (event.url ?? undefined) : visitor.url,
                ip: event.ip ?? visitor.ip,
                user_agent: event.user_agent ?? visitor.userAgent,
                // The visitor's, so never beside an address the event names itself.
                place: event.place ?? (event.ip === undefined ? visitor.place : undefined),
                referrer: errorReferrer(event, visitor),
                // A crawl is nobody's (mettr refuses one with a user).
                user_id: event.type === 'crawl' ? undefined : (event.user_id ?? visitor.userId),
                props: event.props === undefined || Object.keys(event.props).length === 0 ? undefined : event.props,
            }),
        );

        this.schedule();
    }

    /**
     * A subscription of the app's own billing, for MRR when mettr does not
     * read the billing itself (not Stripe, Paddle or Polar). Send it
     * whenever it changes, and every subscription once for the history.
     */
    subscription(subscription: Subscription): void {
        if (!this.enabled) {
            return;
        }

        this.subscriptionBuffer.push(
            defined({
                id: subscription.id,
                status: subscription.status,
                amount: subscription.amount,
                currency: subscription.currency,
                interval: subscription.interval ?? 'month',
                interval_count: subscription.intervalCount ?? 1,
                user_id: subscription.userId,
                plan: subscription.plan,
                started_at: moment(subscription.startedAt),
                canceled_at: moment(subscription.canceledAt),
                changed_at: moment(subscription.changedAt),
            }),
        );

        this.schedule();
    }

    /** Sends what has been collected; what a serverless function awaits before it ends. */
    async flush(): Promise<boolean> {
        clearTimeout(this.timer);
        this.timer = undefined;

        const events = this.buffer;
        const subscriptions = this.subscriptionBuffer;
        this.buffer = [];
        this.subscriptionBuffer = [];

        const results = await Promise.all([
            events.length === 0 ? true : this.send(events),
            subscriptions.length === 0 ? true : this.post(PATHS.subscriptions, 'subscriptions', subscriptions, LIMITS.subscriptionsBatch),
        ]);

        return results.every(Boolean);
    }

    /** Sends events now, in batches of 100, as mettr's ingest API takes them. */
    send(events: MettrEvent[]): Promise<boolean> {
        return this.post(PATHS.events, 'events', events, LIMITS.batch);
    }

    /**
     * Sends history (POST /api/v1/import), in batches of 1,000: each event
     * with its time and the source's own id, so a second run adds nothing.
     */
    import(events: ImportedEvent[]): Promise<boolean> {
        return this.post(PATHS.import, 'events', events, LIMITS.importBatch);
    }

    /** A change under the traffic chart, from a deploy script or CI. */
    async annotation(title: string, options: { url?: string; ts?: Date } = {}): Promise<boolean> {
        return this.request(PATHS.annotations, defined({ title, url: options.url, ts: moment(options.ts) }));
    }

    /** Whether a user agent is a crawler's, as the middleware reads it. */
    isCrawler(userAgent: string | null | undefined): boolean {
        return this.track.crawlers && typeof userAgent === 'string' && this.crawlerPattern.test(userAgent);
    }

    /** Whether a URL or path is one mettr sends nothing for. */
    ignores(url: string | undefined): boolean {
        if (url === undefined) {
            return false;
        }

        const path = pathOf(url);

        return this.ignore.some((pattern) => {
            const glob = `/${pattern.replace(/^\/+/, '')}`;
            const source = glob.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');

            return new RegExp(`^${source}$`).test(path);
        });
    }

    /**
     * What a framework's middleware calls once the response is known: a
     * crawler's request becomes a crawl, a 404 an error, and a sample of
     * requests sends its response time. mettr's own proxy path sends none,
     * nor an MCP server's (its calls are sent as mcp.* events instead).
     */
    finished({ status, ms, route, visitor }: Finished): void {
        if (this.isProxy(visitor.url) || (visitor.url !== undefined && this.mcpPaths.has(pathOf(visitor.url)))) {
            return;
        }

        if (this.isCrawler(visitor.userAgent)) {
            // Its status says a 404 too: no error beside it.
            this.crawl(status, visitor);
        } else if (status === 404 && this.track.notFound) {
            this.error('404', undefined, visitor);
        }

        if (this.responseTimeSample > 0 && this.random() < this.responseTimeSample) {
            this.event('response_time', { ms: Math.round(ms), route: route ?? '(none)', status }, visitor);
        }
    }

    /**
     * Notes a path an MCP server answers on (trackMcp and withMcp do), so
     * the middleware sends no crawl, 404 or timing for it: an assistant's
     * user agent (Claude-User) reads as a crawler's.
     */
    mcpPath(url: string): void {
        if (this.mcpPaths.size < MCP_PATHS) {
            this.mcpPaths.add(pathOf(url));
        }
    }

    /** Whether a URL is under the proxy path. */
    isProxy(url: string | undefined): boolean {
        if (this.proxyPath === null || url === undefined) {
            return false;
        }

        const path = url.startsWith('/') ? url : new URL(url, 'http://localhost').pathname;

        return path.startsWith(`/${this.proxyPath}/`);
    }

    /**
     * The tag for the page's <head>: the script with the site's public key,
     * through the proxy path when there is one; empty while mettr is off.
     */
    scriptTag(): string {
        const attributes = this.scriptAttributes();

        if (attributes === null) {
            return '';
        }

        const html = Object.entries(attributes).map(([name, value]) => ` ${name}="${escape(value)}"`);

        return `<script defer${html.join('')}></script>`;
    }

    /** The script tag's attributes, or null while mettr is off. */
    scriptAttributes(): Record<'src' | 'data-key' | 'data-api', string> | Record<'src' | 'data-key', string> | null {
        if (!this.enabled || this.publicKey === undefined || this.publicKey === '') {
            return null;
        }

        return this.proxyPath === null
            ? { 'data-key': this.publicKey, src: `${this.endpoint}${PATHS.script}` }
            : {
                  'data-key': this.publicKey,
                  'data-api': `/${this.proxyPath}/events`,
                  src: `/${this.proxyPath}/script.js`,
              };
    }

    /**
     * GET {proxy}/script.js: mettr's browser script from your own domain,
     * fetched once an hour and kept in memory. While mettr cannot be
     * reached the page gets an empty script, tried again in a minute.
     */
    async proxyScript(): Promise<{ status: number; headers: Record<string, string>; body: string }> {
        const now = Date.now();

        if (this.script === undefined || this.script.until <= now) {
            const body = await this.fetchScript();

            if (body === null) {
                return this.javascript('/* mettr is unavailable */', PROXY.scriptRetrySeconds);
            }

            this.script = { body, until: now + PROXY.scriptCacheSeconds * 1000 };
        }

        return this.javascript(this.script.body, PROXY.scriptCacheSeconds);
    }

    /**
     * POST {proxy}/events: the browser script's events, through your own
     * domain. They go on with the secret key, carrying what only your server
     * knows: the visitor's address and browser as they reached you, and the
     * signed-in user. So only what a browser may say passes: the types and
     * fields of the public key, never a time, a user, an address or revenue.
     */
    proxyEvents(raw: string, visitor: Visitor): { status: number; body: { message?: string; accepted?: number } } {
        if (new TextEncoder().encode(raw).length > PROXY.maxBytes) {
            return { status: 413, body: { message: 'The body is too large.' } };
        }

        let body: unknown;

        try {
            body = JSON.parse(raw);
        } catch {
            body = null;
        }

        if (
            this.publicKey === undefined ||
            this.publicKey === '' ||
            typeof body !== 'object' ||
            body === null ||
            (body as { key?: unknown }).key !== this.publicKey
        ) {
            return { status: 403, body: { message: "Not this site's key." } };
        }

        const { events } = body as { events?: unknown };
        const list = Array.isArray(events) ? (events as unknown[]) : [body];
        let accepted = 0;

        for (const item of list.slice(0, PROXY.maxEvents)) {
            if (typeof item !== 'object' || item === null) {
                continue;
            }

            const event = item as Record<string, unknown>;

            if (!(PROXY.types as readonly unknown[]).includes(event.type)) {
                continue;
            }

            const kept = Object.fromEntries(
                Object.entries(event).filter(([field]) => (PROXY.fields as readonly string[]).includes(field)),
            );

            this.record({ ...kept, url: typeof event.url === 'string' ? event.url : null } as MettrEvent, visitor);
            accepted++;
        }

        return { status: 202, body: { accepted } };
    }

    /**
     * The proxy for fetch runtimes (Bun, Deno, Workers, Hono, Next): the
     * response for a request under the proxy path, or null for any other.
     */
    async handleProxy(request: Request, visitor: Visitor): Promise<Response | null> {
        if (this.proxyPath === null) {
            return null;
        }

        const path = new URL(request.url).pathname;

        if (request.method === 'GET' && path === `/${this.proxyPath}/script.js`) {
            const script = await this.proxyScript();

            return new Response(script.body, { status: script.status, headers: script.headers });
        }

        if (request.method === 'POST' && path === `/${this.proxyPath}/events`) {
            const result = this.proxyEvents(await request.text(), visitor);

            return Response.json(result.body, { status: result.status });
        }

        return null;
    }

    private javascript(body: string, maxAge: number): { status: number; headers: Record<string, string>; body: string } {
        return {
            status: 200,
            headers: {
                'Content-Type': 'application/javascript; charset=utf-8',
                'Cache-Control': `public, max-age=${maxAge}`,
            },
            body,
        };
    }

    private async fetchScript(): Promise<string | null> {
        try {
            const response = await this.fetcher(`${this.endpoint}${PATHS.script}`, {
                redirect: 'manual',
                signal: AbortSignal.timeout(this.timeout),
            });

            return response.ok ? await response.text() : null;
        } catch {
            return null;
        }
    }

    private schedule(): void {
        if (this.buffer.length >= LIMITS.batch) {
            void this.flush();

            return;
        }

        if (this.timer !== undefined || this.flushInterval <= 0) {
            return;
        }

        this.timer = setTimeout(() => void this.flush(), this.flushInterval);
        // A waiting batch never keeps a Node process alive.
        (this.timer as { unref?: () => void }).unref?.();
    }

    private async post(path: string, key: string, items: object[], size: number): Promise<boolean> {
        if (items.length === 0) {
            return false;
        }

        const results = await Promise.all(chunk(items, size).map((batch) => this.request(path, { [key]: batch })));

        return results.every(Boolean);
    }

    private async request(path: string, body: object): Promise<boolean> {
        if (this.secretKey === undefined || this.secretKey === '') {
            return false;
        }

        try {
            const response = await this.fetcher(`${this.endpoint}${path}`, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${this.secretKey}`,
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'User-Agent': `mettr-node/${VERSION}`,
                },
                body: JSON.stringify(body),
                // The key stays with mettr: a redirect is a failure.
                redirect: 'manual',
                signal: AbortSignal.timeout(this.timeout),
            });

            if (response.status < 200 || response.status >= 300) {
                this.onError?.(new Error(`mettr answered ${response.status} on ${path}`));

                return false;
            }

            return true;
        } catch (error) {
            this.onError?.(new Error(`mettr could not be reached on ${path}: ${(error as Error).name}`));

            return false;
        }
    }
}
