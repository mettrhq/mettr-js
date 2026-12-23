import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker, { mettrWorker, withPlace } from './index';

type Sent = Record<string, unknown>;

let sent: Sent[];
let waited: Promise<unknown>[];
let origin: (request: Request) => Response;

const ctx = { waitUntil: (promise: Promise<unknown>) => waited.push(promise) };
const env = { METTR_SECRET_KEY: 'sk', METTR_PUBLIC_KEY: 'pk' };

// HTMLRewriter as Cloudflare's runtime has it, far enough for the head.
class FakeRewriter {
    private handler: ((element: { append(content: string, options: { html: boolean }): void }) => void) | undefined;

    on(_selector: string, handlers: { element: FakeRewriter['handler'] & {} }) {
        this.handler = handlers.element;

        return this;
    }

    transform(response: Response): Response {
        let added = '';
        this.handler?.({ append: (content) => (added += content) });

        return new Response(response.body === null ? added : `<head>${added}</head>`, response);
    }
}

beforeEach(() => {
    sent = [];
    waited = [];
    origin = () => new Response('<html></html>', { headers: { 'content-type': 'text/html; charset=utf-8' } });
    // One request in twenty sends its response time: none here, so a test
    // sees only what it asserts.
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    vi.stubGlobal('HTMLRewriter', FakeRewriter);
    vi.stubGlobal('fetch', async (input: Request | string, init: RequestInit = {}) => {
        const url = typeof input === 'string' ? input : input.url;

        if (url.endsWith('/api/v1/events')) {
            sent.push(...(JSON.parse(init.body as string).events as Sent[]));

            return new Response('{}', { status: 202 });
        }

        if (url === 'https://mettr.app/script.js') {
            return new Response('/* s */');
        }

        return origin(input as Request);
    });
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

async function settle(): Promise<void> {
    await Promise.all(waited);
}

describe('the worker', () => {
    it('passes the request to the origin and adds the tag to an html page', async () => {
        const response = await worker.fetch(new Request('https://example.com/pricing'), env, ctx);

        expect(await response.text()).toBe('<head><script defer data-key="pk" data-api="/_live/events" src="/_live/script.js"></script></head>');
    });

    it('leaves other responses, and every page when told, as they are', async () => {
        origin = () => new Response('{}', { headers: { 'content-type': 'application/json' } });
        expect(await (await worker.fetch(new Request('https://example.com/api'), env, ctx)).text()).toBe('{}');

        origin = () => new Response('<p>gone</p>', { status: 404, headers: { 'content-type': 'text/html' } });
        expect(await (await worker.fetch(new Request('https://example.com/x'), env, ctx)).text()).toBe('<p>gone</p>');

        origin = () => new Response('plain');
        expect(await (await worker.fetch(new Request('https://example.com/y'), env, ctx)).text()).toBe('plain');

        origin = () => new Response(null, { status: 204 });
        expect((await worker.fetch(new Request('https://example.com/z'), env, ctx)).status).toBe(204);

        origin = () => new Response('<html></html>', { headers: { 'content-type': 'text/html' } });
        expect(await (await worker.fetch(new Request('https://example.com/'), { ...env, METTR_INJECT: 'false' }, ctx)).text()).toBe('<html></html>');

        vi.stubGlobal('HTMLRewriter', undefined);
        expect(await (await worker.fetch(new Request('https://example.com/'), env, ctx)).text()).toBe('<html></html>');
    });

    it('sends a crawler\'s visit with the status the origin answered', async () => {
        origin = () => new Response('gone', { status: 410 });
        await worker.fetch(
            new Request('https://example.com/old', { headers: { 'user-agent': 'GPTBot/1.1', 'cf-connecting-ip': '203.0.113.7' } }),
            env,
            ctx,
        );
        await settle();

        expect(sent).toEqual([{ type: 'crawl', url: 'https://example.com/old', ip: '203.0.113.7', user_agent: 'GPTBot/1.1', props: { status: 410 } }]);
    });

    it('sends a person\'s 404 with the user and leaves staff out', async () => {
        origin = () => new Response('', { status: 404 });
        const fetch = mettrWorker<typeof env>({
            user: (request) => request.headers.get('x-user') ?? undefined,
            staff: (request) => request.headers.has('x-staff'),
        });

        await fetch(new Request('https://example.com/nope', { headers: { 'x-user': '42', referer: 'https://example.com/docs' } }), env, ctx);
        await fetch(new Request('https://example.com/nope', { headers: { 'x-staff': '1' } }), env, ctx);
        await settle();

        expect(sent).toEqual([{ type: 'error', name: '404', url: 'https://example.com/nope', referrer: 'https://example.com/docs', user_id: '42' }]);
    });

    it("sends a person's 5xx as a server error, a crawler's as its visit alone", async () => {
        origin = () => new Response('', { status: 522 });

        await worker.fetch(new Request('https://example.com/pricing'), env, ctx);
        await worker.fetch(new Request('https://example.com/pricing', { headers: { 'user-agent': 'GPTBot/1.1' } }), env, ctx);
        await settle();

        expect(sent).toEqual([
            { type: 'error', name: 'server_error', url: 'https://example.com/pricing', props: { status: 522 } },
            { type: 'crawl', url: 'https://example.com/pricing', user_agent: 'GPTBot/1.1', props: { status: 522 } },
        ]);
    });

    it('sends a sample of response times with how the cache answered and where', async () => {
        vi.spyOn(Math, 'random').mockReturnValue(0.01);
        origin = () => new Response('', { headers: { 'cf-cache-status': 'HIT' } });
        const request = Object.assign(new Request('https://example.com/pricing'), { cf: { colo: 'WAW', country: 'PL', city: 'Warsaw' } });
        await worker.fetch(request, env, ctx);

        origin = () => new Response('');
        await worker.fetch(new Request('https://example.com/pricing'), env, ctx);
        await settle();

        expect(sent).toEqual([
            { type: 'event', name: 'response_time', url: 'https://example.com/pricing', props: { ms: expect.any(Number), status: 200, cache: 'hit', colo: 'WAW' }, place: { country: 'PL', city: 'Warsaw' } },
            { type: 'event', name: 'response_time', url: 'https://example.com/pricing', props: { ms: expect.any(Number), status: 200 } },
        ]);
    });

    it('sends nothing for assets unless told', async () => {
        origin = () => new Response('', { status: 404 });
        const bot = { headers: { 'user-agent': 'Googlebot-Image/1.0' } };

        await worker.fetch(new Request('https://example.com/logo.png', bot), env, ctx);
        await mettrWorker({ assets: true })(new Request('https://example.com/app.js', bot), env, ctx);
        await settle();

        expect(sent.map((event) => event.url)).toEqual(['https://example.com/app.js']);
    });

    it("sends nothing for an MCP client's request", async () => {
        origin = () => new Response('', { status: 401 });

        await worker.fetch(
            new Request('https://example.com/mcp', { method: 'POST', headers: { 'user-agent': 'Claude-User (claude-code/2.1)', accept: 'application/json, text/event-stream' } }),
            env,
            ctx,
        );
        await settle();

        expect(sent).toEqual([]);
    });

    it('serves the proxy from the site\'s own domain', async () => {
        const script = await worker.fetch(new Request('https://example.com/_live/script.js'), env, ctx);
        expect(await script.text()).toBe('/* s */');

        const posted = await worker.fetch(
            new Request('https://example.com/_live/events', {
                method: 'POST',
                headers: { 'cf-connecting-ip': '198.51.100.9' },
                body: JSON.stringify({ key: 'pk', type: 'pageview', url: 'https://example.com/' }),
            }),
            env,
            ctx,
        );
        expect(posted.status).toBe(202);
        await settle();

        expect(sent).toEqual([{ type: 'pageview', url: 'https://example.com/', ip: '198.51.100.9' }]);
    });

    it('takes a custom origin and its settings from the environment', async () => {
        const custom = mettrWorker({ origin: async () => new Response('from elsewhere', { status: 404 }) });

        expect(await (await custom(new Request('https://example.com/up'), { ...env, METTR_IGNORE: '/up, /health/*' }, ctx)).text()).toBe('from elsewhere');
        await settle();
        expect(sent).toEqual([]);
    });

    it('sends nothing without a key', async () => {
        origin = () => new Response('', { status: 404 });
        await worker.fetch(new Request('https://example.com/nope'), {}, ctx);
        await settle();

        expect(sent).toEqual([]);
    });
});

it("hands the visitor's place to the app behind when told to", async () => {
    const seen: (string | null)[] = [];
    const own = mettrWorker({
        origin: async (request) => {
            seen.push(withPlace(request).headers.get('mettr-place'));

            return new Response('');
        },
    });

    await own(Object.assign(new Request('https://example.com/'), { cf: { country: 'UA' } }), env, ctx);

    expect(seen).toEqual([encodeURIComponent('{"country":"UA"}')]);
});
