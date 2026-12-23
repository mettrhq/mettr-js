import { Mettr as Client } from '@mettr/node';
import { type NextFetchEvent, NextRequest, NextResponse } from 'next/server';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ headers: new Headers(), after: [] as (() => unknown)[] }));

vi.mock('next/headers', () => ({ headers: async () => state.headers }));
vi.mock('next/server', async (original) => ({
    ...(await original<typeof import('next/server')>()),
    after: (task: () => unknown) => state.after.push(task),
}));

const { Mettr, getMettr, resetMettr, URL_HEADER } = await import('./index');
const { matcher, withMettr } = await import('./middleware');
const server = await import('./server');
const client = await import('./client');

type Sent = { url: string; body: { events?: Record<string, unknown>[]; subscriptions?: unknown[] } };

let sent: Sent[];

function events(): Record<string, unknown>[] {
    return sent.flatMap((item) => item.body.events ?? []);
}

function event(): NextFetchEvent & { waited: Promise<unknown>[] } {
    const waited: Promise<unknown>[] = [];

    return { waited, waitUntil: (promise: Promise<unknown>) => waited.push(promise) } as unknown as NextFetchEvent & { waited: Promise<unknown>[] };
}

async function settle(fetchEvent?: { waited: Promise<unknown>[] }): Promise<void> {
    await Promise.all(fetchEvent?.waited ?? []);
    await Promise.all(state.after.splice(0).map((task) => task()));
}

beforeEach(() => {
    sent = [];
    state.headers = new Headers();
    state.after = [];
    resetMettr();
    vi.stubEnv('METTR_SECRET_KEY', 'sk_test');
    vi.stubEnv('METTR_PUBLIC_KEY', 'pk_test');
    vi.stubEnv('METTR_ENABLED', 'true');
    vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
        if (input.endsWith('/script.js')) {
            return new Response('/* s */');
        }

        sent.push({ url: input, body: JSON.parse(init.body as string) });

        return new Response('{}', { status: 202 });
    });
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

describe('<Mettr />', () => {
    it('adds the script through the first-party path', () => {
        expect(renderToStaticMarkup(Mettr())).toBe('<script defer="" data-key="pk_test" data-api="/_live/events" src="/_live/script.js"></script>');
        expect(renderToStaticMarkup(Mettr({ publicKey: 'pk_other' }))).toContain('data-key="pk_other"');
    });

    it('renders nothing while mettr is off', () => {
        vi.stubEnv('METTR_ENABLED', 'false');
        resetMettr();

        expect(Mettr()).toBeNull();
    });

    it('shares one client, sending only when flushed', () => {
        expect(getMettr()).toBe(getMettr());
        expect(getMettr()).toBeInstanceOf(Client);
        expect(getMettr().flushInterval).toBe(0);
    });
});

describe('the middleware', () => {
    it('serves the script and the events from your own domain', async () => {
        const middleware = withMettr(undefined, { user: async () => '42', staff: () => false });
        const fetchEvent = event();

        const script = await middleware(new NextRequest('https://example.com/_live/script.js'), fetchEvent);
        expect(await script.text()).toBe('/* s */');

        const posted = await middleware(
            new NextRequest('https://example.com/_live/events', {
                method: 'POST',
                headers: { 'x-forwarded-for': '203.0.113.7' },
                body: JSON.stringify({ key: 'pk_test', type: 'pageview', url: 'https://example.com/' }),
            }),
            fetchEvent,
        );
        expect(posted.status).toBe(202);

        await settle(fetchEvent);
        expect(events()).toEqual([{ type: 'pageview', url: 'https://example.com/', ip: '203.0.113.7', user_id: '42' }]);
    });

    it('hands the page its url and sends nothing for a person', async () => {
        const fetchEvent = event();
        const response = await withMettr()(new NextRequest('https://example.com/pricing?x=1'), fetchEvent);

        expect(response.headers.get('x-middleware-next')).toBe('1');
        expect(response.headers.get(`x-middleware-request-${URL_HEADER}`)).toBe('https://example.com/pricing?x=1');
        expect(fetchEvent.waited).toHaveLength(0);
    });

    it('sends a crawler\'s visit, with the status your middleware answered', async () => {
        const fetchEvent = event();
        const bot = { headers: { 'user-agent': 'Mozilla/5.0 (compatible; bingbot/2.0)' } };

        await withMettr()(new NextRequest('https://example.com/a', bot), fetchEvent);
        await withMettr(() => NextResponse.redirect('https://example.com/b', 301))(new NextRequest('https://example.com/old', bot), fetchEvent);
        await withMettr(() => NextResponse.rewrite('https://example.com/c'))(new NextRequest('https://example.com/c', bot), fetchEvent);
        await withMettr(() => NextResponse.next())(new NextRequest('https://example.com/d', bot), fetchEvent);
        await withMettr(() => undefined)(new NextRequest('https://example.com/e', bot), fetchEvent);
        await settle(fetchEvent);

        expect(events().map((item) => [item.type, item.url, (item.props as { status: number }).status])).toEqual([
            ['crawl', 'https://example.com/a', 200],
            ['crawl', 'https://example.com/old', 301],
            ['crawl', 'https://example.com/c', 200],
            ['crawl', 'https://example.com/d', 200],
            ['crawl', 'https://example.com/e', 200],
        ]);
    });

    it("sends no crawl for an MCP client's request", async () => {
        const fetchEvent = event();
        const headers = { 'user-agent': 'Claude-User (claude-code/2.1)', accept: 'application/json, text/event-stream' };

        await withMettr()(new NextRequest('https://example.com/mcp', { method: 'POST', headers }), fetchEvent);
        await settle(fetchEvent);

        expect(events()).toEqual([]);
    });

    it('matches every page but next\'s own files', () => {
        const pattern = new RegExp(`^${matcher[0]}$`);

        expect(pattern.test('/pricing')).toBe(true);
        expect(pattern.test('/_live/script.js')).toBe(true);
        expect(pattern.test('/_next/static/chunk.js')).toBe(false);
    });
});

describe('the server helpers', () => {
    beforeEach(() => {
        state.headers = new Headers({
            [URL_HEADER]: 'https://example.com/settings',
            'user-agent': 'Mozilla/5.0',
            'x-forwarded-for': '198.51.100.9',
            referer: 'https://example.com/',
        });
    });

    it('send the app\'s own events after the response', async () => {
        await server.track('signup', { plan: 'pro' }, { userId: '42' });
        await server.trackError('PaymentFailed');
        await server.trackRevenue('order', 49, 'EUR', { items: 1 });
        server.trackSubscription({ id: 'sub_1', status: 'active', amount: 19, currency: 'USD' });
        expect(sent).toHaveLength(0);

        await settle();

        expect(events()).toEqual([
            { type: 'event', name: 'signup', props: { plan: 'pro' }, url: 'https://example.com/settings', ip: '198.51.100.9', user_agent: 'Mozilla/5.0', user_id: '42' },
            // The page they came from goes with an error alone.
            { type: 'error', name: 'PaymentFailed', url: 'https://example.com/settings', ip: '198.51.100.9', user_agent: 'Mozilla/5.0', referrer: 'https://example.com/' },
            { type: 'revenue', name: 'order', revenue: { amount: 49, currency: 'EUR' }, props: { items: 1 }, url: 'https://example.com/settings', ip: '198.51.100.9', user_agent: 'Mozilla/5.0' },
        ]);
        expect(sent.find((item) => item.url.endsWith('/subscriptions'))?.body.subscriptions).toHaveLength(1);
    });

    it('say where Cloudflare places the visitor', async () => {
        state.headers = new Headers({ 'x-forwarded-for': '104.16.0.1', 'cf-connecting-ip': '198.51.100.9', 'cf-ipcountry': 'UA' });
        await server.track('x');
        // As Cloudflare sends it: the visitor first, its own node after.
        state.headers = new Headers({ 'x-forwarded-for': '198.51.100.9, 104.16.0.1', 'cf-connecting-ip': '198.51.100.9', 'cf-ipcountry': 'UA' });
        await server.track('x');
        await settle();

        const event = { type: 'event', name: 'x', ip: '198.51.100.9', place: { country: 'UA' } };
        expect(events()).toEqual([event, event]);
    });

    it('read a request the middleware did not see', async () => {
        state.headers = new Headers();
        await server.track('x');
        await settle();

        expect(events()).toEqual([{ type: 'event', name: 'x' }]);
    });

    it('report a person\'s 404, never a crawler\'s', async () => {
        await server.reportNotFound();
        state.headers.set('user-agent', 'GPTBot/1.1');
        await server.reportNotFound();
        await settle();

        expect(events()).toMatchObject([{ type: 'error', name: '404', url: 'https://example.com/settings' }]);
    });

    it('report an error of a page by its class', async () => {
        const context = { routerKind: 'App Router', routePath: '/x', routeType: 'render', revalidateReason: undefined } as const;

        await server.onRequestError(new TypeError('secret'), { path: '/x?y=1', method: 'GET', headers: { host: 'example.com', 'user-agent': ['A'] } }, context);
        await server.onRequestError(new RangeError('z'), { path: '/y', method: 'GET', headers: { host: 'example.com', 'x-forwarded-proto': 'http' } }, context);
        await server.onRequestError(new Error('no host'), { path: '/z', method: 'GET', headers: {} }, context);

        expect(events()).toEqual([
            { type: 'error', name: 'exception', props: { class: 'TypeError' }, url: 'https://example.com/x?y=1', user_agent: 'A' },
            { type: 'error', name: 'exception', props: { class: 'RangeError' }, url: 'http://example.com/y' },
            { type: 'error', name: 'exception', props: { class: 'Error' }, url: '/z' },
        ]);
    });

    it('count an MCP route handler\'s calls, sent after the response', async () => {
        const handler = server.withMcp(async () => Response.json({ jsonrpc: '2.0', id: 1, result: { content: [] } }), { userId: () => '7' });
        const call = () =>
            new Request('https://example.com/mcp', {
                method: 'POST',
                headers: { 'user-agent': 'Claude-User (claude-code/2.1)' },
                body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'validate_xml' } }),
            });

        await (await handler(call())).text();
        await (await handler(call())).text();
        // Sent as soon as the answer has gone; after() keeps the function alive until then.
        expect(state.after).toHaveLength(2);

        await settle();

        expect(events()).toEqual([
            { type: 'event', name: 'mcp.tool', user_id: '7', props: { tool: 'validate_xml', client: 'Claude-User', outcome: 'ok', duration_ms: expect.any(Number) } },
            { type: 'event', name: 'mcp.tool', user_id: '7', props: { tool: 'validate_xml', client: 'Claude-User', outcome: 'ok', duration_ms: expect.any(Number) } },
        ]);
    });
});

describe('the client helpers', () => {
    it('are the browser package\'s', () => {
        expect(typeof client.track).toBe('function');
        expect(typeof client.set).toBe('function');
    });
});
