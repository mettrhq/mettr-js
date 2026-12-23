import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { client, events, fakeFetch } from '../test/fake';
import { MAX_REFERRER, Mettr, VERSION } from './client';

const visitor = {
    url: 'https://example.com/pricing?plan=pro',
    ip: '203.0.113.7',
    userAgent: 'Mozilla/5.0',
    userId: '42',
};

afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
});

describe('settings', () => {
    beforeEach(() => {
        vi.stubEnv('METTR_SECRET_KEY', 'sk_env');
        vi.stubEnv('METTR_PUBLIC_KEY', 'pk_env');
        vi.stubEnv('METTR_ENDPOINT', 'https://mettr.example/');
    });

    it('come from the environment', () => {
        vi.stubEnv('METTR_PROXY_PATH', '/stats/');
        vi.stubEnv('METTR_ENABLED', 'true');
        const mettr = new Mettr();

        expect(mettr.secretKey).toBe('sk_env');
        expect(mettr.publicKey).toBe('pk_env');
        expect(mettr.endpoint).toBe('https://mettr.example');
        expect(mettr.proxyPath).toBe('stats');
        expect(mettr.enabled).toBe(true);
        expect(mettr.timeout).toBe(3000);
        expect(mettr.ignore).toEqual(['/up']);
        expect(mettr.track).toEqual({ notFound: true, exceptions: true, crawlers: true });
    });

    it('are off outside production unless told', () => {
        vi.stubEnv('NODE_ENV', 'development');
        expect(new Mettr().enabled).toBe(false);

        vi.stubEnv('NODE_ENV', 'production');
        expect(new Mettr().enabled).toBe(true);

        vi.stubEnv('METTR_ENABLED', 'off');
        expect(new Mettr().enabled).toBe(false);

        vi.stubEnv('METTR_ENABLED', '');
        expect(new Mettr().enabled).toBe(true);
    });

    it('take the options over the environment', () => {
        const mettr = new Mettr({ secretKey: 'sk', endpoint: 'https://a.test', proxyPath: null, enabled: false });

        expect([mettr.secretKey, mettr.endpoint, mettr.proxyPath, mettr.enabled]).toEqual(['sk', 'https://a.test', null, false]);
        expect(new Mettr({ proxyPath: '' }).proxyPath).toBeNull();
        expect(new Mettr().proxyPath).toBe('_live');
    });

    it('run without a process, as on the edge', () => {
        const process = globalThis.process;
        vi.stubGlobal('process', undefined);

        try {
            const mettr = new Mettr();
            expect(mettr.enabled).toBe(false);
            expect(mettr.endpoint).toBe('https://mettr.app');
        } finally {
            vi.stubGlobal('process', process);
        }
    });
});

describe('events', () => {
    it('carry what the request knows of the visitor', async () => {
        const { mettr, sent } = client();

        mettr.event('signup', { plan: 'pro' }, visitor);
        mettr.error('PaymentFailed', undefined, visitor);
        mettr.revenue('order', 49.5, 'EUR', { items: 2 }, visitor);
        mettr.revenue('refund', -10, 'EUR');
        mettr.event('export');
        await mettr.flush();

        expect(sent).toHaveLength(1);
        expect(sent[0]!.url).toBe('https://mettr.app/api/v1/events');
        expect(sent[0]!.init.headers).toEqual({
            Authorization: 'Bearer sk_test',
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'User-Agent': `mettr-node/${VERSION}`,
        });
        expect(sent[0]!.init.redirect).toBe('manual');
        expect(events(sent)).toEqual([
            { type: 'event', name: 'signup', props: { plan: 'pro' }, url: visitor.url, ip: visitor.ip, user_agent: 'Mozilla/5.0', user_id: '42' },
            { type: 'error', name: 'PaymentFailed', url: visitor.url, ip: visitor.ip, user_agent: 'Mozilla/5.0', user_id: '42' },
            { type: 'revenue', name: 'order', revenue: { amount: 49.5, currency: 'EUR' }, props: { items: 2 }, url: visitor.url, ip: visitor.ip, user_agent: 'Mozilla/5.0', user_id: '42' },
            { type: 'revenue', name: 'refund', revenue: { amount: -10, currency: 'EUR' } },
            { type: 'event', name: 'export' },
        ]);
    });

    it('keep an address of their own, even none, and drop empty props', async () => {
        const { mettr, sent } = client();

        mettr.record({ type: 'event', name: 'a', url: 'https://example.com/own', props: {} }, visitor);
        mettr.record({ type: 'presence', url: null }, visitor);
        mettr.record({ type: 'event', name: 'b', user_id: '7', ip: '198.51.100.1', user_agent: 'Bot' }, { ...visitor, place: { country: 'UA' } });
        await mettr.flush();

        expect(events(sent)).toEqual([
            { type: 'event', name: 'a', url: 'https://example.com/own', ip: visitor.ip, user_agent: 'Mozilla/5.0', user_id: '42' },
            { type: 'presence', ip: visitor.ip, user_agent: 'Mozilla/5.0', user_id: '42' },
            { type: 'event', name: 'b', url: visitor.url, ip: '198.51.100.1', user_agent: 'Bot', user_id: '7' },
        ]);
    });

    it('send a crawl as nobody\'s', async () => {
        const { mettr, sent } = client();

        mettr.crawl(200, { ...visitor, userAgent: 'GPTBot/1.0', place: { country: 'UA' } });
        await mettr.flush();

        expect(events(sent)).toEqual([
            { type: 'crawl', props: { status: 200 }, url: visitor.url, ip: visitor.ip, user_agent: 'GPTBot/1.0', place: { country: 'UA' } },
        ]);
    });

    it('send nothing while mettr is off, for staff, or on an ignored path', async () => {
        const off = client({ enabled: false });
        off.mettr.event('a');
        off.mettr.subscription({ id: 's', status: 'active', amount: 1, currency: 'USD' });
        await off.mettr.flush();
        expect(off.sent).toHaveLength(0);

        const { mettr, sent } = client({ ignore: ['up', '/health/*'] });
        mettr.event('staff', {}, { ...visitor, staff: true });
        mettr.event('up', {}, { url: 'https://example.com/up?x=1' });
        mettr.event('health', {}, { url: '/health/db' });
        mettr.event('kept', {}, { url: '/upgrade' });
        await mettr.flush();

        expect(events(sent).map((event) => event.name)).toEqual(['kept']);
    });

    it('report an exception by its class, never its message', async () => {
        class PaymentFailed extends Error {}
        const { mettr, sent } = client();

        mettr.exception(new PaymentFailed('card 4242 declined'));
        mettr.exception(new TypeError('x'));
        mettr.exception(Object.assign(new Error('y'), { name: 'AbortError' }));
        mettr.exception('a string');
        await mettr.flush();

        expect(events(sent).map((event) => event.props)).toEqual([
            { class: 'PaymentFailed' },
            { class: 'TypeError' },
            { class: 'AbortError' },
            { class: 'string' },
        ]);

        // A client's error is the request's fault: not reported.
        const clientErrors = client();
        clientErrors.mettr.exception(Object.assign(new Error('too large'), { statusCode: 413 }));
        clientErrors.mettr.exception(Object.assign(new Error('not found'), { status: 404 }));
        clientErrors.mettr.exception(Object.assign(new Error('down'), { status: 503 }));
        clientErrors.mettr.exception(null);
        await clientErrors.mettr.flush();
        expect(events(clientErrors.sent).map((event) => event.props)).toEqual([{ class: 'Error' }, { class: 'object' }]);

        const quiet = client({ track: { exceptions: false } });
        quiet.mettr.exception(new Error('x'));
        await quiet.mettr.flush();
        expect(quiet.sent).toHaveLength(0);
    });
});

describe('sending', () => {
    it('goes in batches of 100', async () => {
        const { mettr, sent } = client();

        expect(await mettr.send(Array.from({ length: 250 }, (_, index) => ({ type: 'event' as const, name: `e${index}` })))).toBe(true);
        expect(sent.map((item) => (item.body!.events as unknown[]).length)).toEqual([100, 100, 50]);
    });

    it('flushes on its own once a batch is full', async () => {
        const { mettr, sent } = client();

        for (let index = 0; index < 100; index++) {
            mettr.event('e');
        }

        await vi.waitFor(() => expect(sent).toHaveLength(1));
    });

    it('waits the flush interval, once, without keeping the process alive', async () => {
        vi.useFakeTimers();
        const { mettr, sent } = client({ flushInterval: 1000 });

        mettr.event('a');
        mettr.event('b');
        expect(sent).toHaveLength(0);

        await vi.advanceTimersByTimeAsync(1000);
        expect(events(sent).map((event) => event.name)).toEqual(['a', 'b']);
    });

    it('answers false, and tells onError without the events, when mettr refuses or cannot be reached', async () => {
        const errors: string[] = [];
        const refused = fakeFetch(422);
        const mettr = new Mettr({ secretKey: 'sk', enabled: true, fetch: refused.fetcher, onError: (error) => errors.push(error.message) });

        expect(await mettr.send([{ type: 'event', name: 'secret-thing' }])).toBe(false);

        const down = fakeFetch(() => {
            throw new TypeError('fetch failed');
        });
        const unreachable = new Mettr({ secretKey: 'sk', enabled: true, fetch: down.fetcher, onError: (error) => errors.push(error.message) });
        expect(await unreachable.send([{ type: 'event', name: 'x' }])).toBe(false);

        // A redirect is a failure: the key stays with mettr.
        const moved = new Mettr({ secretKey: 'sk', enabled: true, fetch: fakeFetch(301).fetcher });
        expect(await moved.send([{ type: 'event', name: 'x' }])).toBe(false);

        expect(errors).toEqual(['mettr answered 422 on /api/v1/events', 'mettr could not be reached on /api/v1/events: TypeError']);
    });

    it('sends nothing without a secret key or anything to send', async () => {
        const fake = fakeFetch();
        const mettr = new Mettr({ enabled: true, secretKey: '', fetch: fake.fetcher });

        expect(await mettr.send([{ type: 'event', name: 'x' }])).toBe(false);
        expect(await mettr.send([])).toBe(false);
        expect(await mettr.flush()).toBe(true);
        expect(fake.sent).toHaveLength(0);
    });

    it('uses the global fetch by default', async () => {
        const fake = fakeFetch();
        vi.stubGlobal('fetch', fake.fetcher);

        try {
            expect(await new Mettr({ secretKey: 'sk' }).send([{ type: 'event', name: 'x' }])).toBe(true);
            expect(fake.sent).toHaveLength(1);
        } finally {
            vi.unstubAllGlobals();
        }
    });
});

describe('subscriptions, history and annotations', () => {
    it('sends subscriptions as the api takes them', async () => {
        const { mettr, sent } = client();

        mettr.subscription({
            id: 'sub_1',
            status: 'active',
            amount: 19,
            currency: 'USD',
            userId: '42',
            plan: 'Pro',
            startedAt: new Date('2026-01-02T03:04:05.678Z'),
            canceledAt: new Date('2026-12-01T00:00:00Z'),
            changedAt: new Date('2026-12-01T00:00:00Z'),
        });
        mettr.subscription({ id: 'sub_2', status: 'trialing', amount: 190, currency: 'USD', interval: 'year', intervalCount: 2 });
        await mettr.flush();

        expect(sent[0]!.url).toBe('https://mettr.app/api/v1/subscriptions');
        expect(sent[0]!.body).toEqual({
            subscriptions: [
                {
                    id: 'sub_1', status: 'active', amount: 19, currency: 'USD', interval: 'month', interval_count: 1,
                    user_id: '42', plan: 'Pro', started_at: '2026-01-02T03:04:05Z', canceled_at: '2026-12-01T00:00:00Z', changed_at: '2026-12-01T00:00:00Z',
                },
                { id: 'sub_2', status: 'trialing', amount: 190, currency: 'USD', interval: 'year', interval_count: 2 },
            ],
        });
    });

    it('imports history in batches of 1,000', async () => {
        const { mettr, sent } = client();
        const history = Array.from({ length: 1500 }, (_, index) => ({
            type: 'pageview' as const,
            url: 'https://example.com/',
            ts: '2025-01-01T00:00:00Z',
            source_id: `row-${index}`,
        }));

        expect(await mettr.import(history)).toBe(true);
        expect(sent.map((item) => [item.url, (item.body!.events as unknown[]).length])).toEqual([
            ['https://mettr.app/api/v1/import', 1000],
            ['https://mettr.app/api/v1/import', 500],
        ]);
    });

    it('notes a change under the traffic chart', async () => {
        const { mettr, sent } = client();

        expect(await mettr.annotation('Deployed v2', { url: 'https://github.com/acme/app/releases/v2', ts: new Date('2026-12-03T10:00:00Z') })).toBe(true);
        expect(await mettr.annotation('Hotfix')).toBe(true);
        expect(sent.map((item) => [item.url, item.body])).toEqual([
            ['https://mettr.app/api/v1/annotations', { title: 'Deployed v2', url: 'https://github.com/acme/app/releases/v2', ts: '2026-12-03T10:00:00Z' }],
            ['https://mettr.app/api/v1/annotations', { title: 'Hotfix' }],
        ]);
    });
});

describe('a finished request', () => {
    it('sends a crawler\'s as a crawl, with no 404 beside it', async () => {
        const { mettr, sent } = client();

        mettr.finished({ status: 404, ms: 3, visitor: { ...visitor, userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1)' } });
        await mettr.flush();

        expect(events(sent)).toMatchObject([{ type: 'crawl', props: { status: 404 } }]);
        expect(mettr.isCrawler(null)).toBe(false);
    });

    it('sends a person\'s 404 as an error', async () => {
        const { mettr, sent } = client();

        mettr.finished({ status: 404, ms: 3, visitor });
        mettr.finished({ status: 200, ms: 3, visitor });
        await mettr.flush();

        expect(events(sent)).toMatchObject([{ type: 'error', name: '404', url: visitor.url }]);
    });

    it("sends an error with the page the visitor came from, none too long, empty or another event's", async () => {
        const { mettr, sent } = client();
        const from = { ...visitor, referrer: 'https://example.com/docs' };

        mettr.finished({ status: 404, ms: 3, visitor: from });
        mettr.error('PaymentFailed', undefined, from);
        // One the event names wins, even on another kind of event.
        mettr.record({ type: 'pageview', referrer: 'https://www.google.com/' }, from);
        mettr.event('signup', undefined, from);
        mettr.error('404', undefined, { ...visitor, referrer: '' });
        mettr.error('404', undefined, { ...visitor, referrer: `https://example.com/${'a'.repeat(MAX_REFERRER)}` });
        await mettr.flush();

        expect(events(sent).map((event) => event.referrer)).toEqual([
            'https://example.com/docs',
            'https://example.com/docs',
            'https://www.google.com/',
            undefined,
            undefined,
            undefined,
        ]);
    });

    it('sends neither when told not to', async () => {
        const { mettr, sent } = client({ track: { notFound: false, crawlers: false } });

        mettr.finished({ status: 404, ms: 3, visitor });
        mettr.finished({ status: 200, ms: 3, visitor: { ...visitor, userAgent: 'GPTBot' } });
        await mettr.flush();

        expect(sent).toHaveLength(0);
    });

    it('sends a sample of response times, by route', async () => {
        const { mettr, sent } = client({ random: () => 0.01 });

        mettr.finished({ status: 200, ms: 12.6, route: '/posts/:id', visitor });
        mettr.finished({ status: 500, ms: 40, visitor });
        await mettr.flush();

        expect(events(sent).map((event) => event.props)).toEqual([
            { ms: 13, route: '/posts/:id', status: 200 },
            { ms: 40, route: '(none)', status: 500 },
        ]);

        const never = client({ random: () => 0, responseTimeSample: 0 });
        never.mettr.finished({ status: 200, ms: 1, visitor });
        await never.mettr.flush();
        expect(never.sent).toHaveLength(0);
    });

    it('sends nothing for the proxy\'s own path', async () => {
        const { mettr, sent } = client({ random: () => 0 });

        mettr.finished({ status: 404, ms: 1, visitor: { url: 'https://example.com/_live/nope' } });
        mettr.finished({ status: 404, ms: 1, visitor: { url: '/_live/nope' } });
        await mettr.flush();

        expect(sent).toHaveLength(0);
        expect(mettr.isProxy(undefined)).toBe(false);
        expect(client({ proxyPath: null }).mettr.isProxy('/_live/events')).toBe(false);
    });

    it('ignores nothing without a url', () => {
        expect(client().mettr.ignores(undefined)).toBe(false);
    });
});

describe('the script tag', () => {
    it('goes through the proxy path', () => {
        expect(client().mettr.scriptTag()).toBe('<script defer data-key="pk_test" data-api="/_live/events" src="/_live/script.js"></script>');
    });

    it('comes from mettr without a proxy, escaped', () => {
        expect(client({ proxyPath: null, publicKey: 'pk_"x"' }).mettr.scriptTag()).toBe(
            '<script defer data-key="pk_&#34;x&#34;" src="https://mettr.app/script.js"></script>',
        );
    });

    it('is empty while mettr is off or has no public key', () => {
        expect(client({ enabled: false }).mettr.scriptTag()).toBe('');
        expect(client({ publicKey: '' }).mettr.scriptTag()).toBe('');
    });
});

describe('a signed-in user', () => {
    it('is signed as mettr checks it: HMAC-SHA256 of the id with the hash of the secret key', async () => {
        // The app's App\Ingest\Identity::signWithSecret('sk_test', '4821').
        expect(await new Mettr({ secretKey: 'sk_test' }).userSignature('4821')).toBe(
            'f55ba96658adf7260a0e16c6ab437b3e6a3521d1ba32ede1ea39bf32fceb2d33',
        );
    });

    it('is not signed without a secret key', async () => {
        expect(await new Mettr({ secretKey: '' }).userSignature('4821')).toBeNull();
    });
});

describe('the proxy', () => {
    it('serves the script, kept for an hour', async () => {
        vi.useFakeTimers();
        let calls = 0;
        const { mettr } = client({
            fetch: (async () => {
                calls++;

                return new Response(`/* script ${calls} */`);
            }) as typeof fetch,
        });

        const first = await mettr.proxyScript();
        expect(first).toEqual({
            status: 200,
            headers: { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
            body: '/* script 1 */',
        });
        expect((await mettr.proxyScript()).body).toBe('/* script 1 */');

        vi.advanceTimersByTime(3600 * 1000);
        expect((await mettr.proxyScript()).body).toBe('/* script 2 */');
    });

    it('serves an empty script for a minute while mettr cannot be reached', async () => {
        const down = client({
            fetch: (async () => {
                throw new TypeError('fetch failed');
            }) as typeof fetch,
        });
        expect(await down.mettr.proxyScript()).toMatchObject({ body: '/* mettr is unavailable */', headers: { 'Cache-Control': 'public, max-age=60' } });

        const failing = client({ fetch: fakeFetch(500).fetcher });
        expect((await failing.mettr.proxyScript()).body).toBe('/* mettr is unavailable */');
    });

    it('passes on only what a browser may send, with the visitor as the server saw them', async () => {
        const { mettr, sent } = client();

        const result = mettr.proxyEvents(
            JSON.stringify({
                key: 'pk_test',
                events: [
                    { type: 'pageview', url: 'https://example.com/a', referrer: 'https://google.com/', user_id: 'forged', ts: '2020-01-01' },
                    { type: 'revenue', name: 'fake', revenue: { amount: 1000, currency: 'USD' } },
                    { type: 'error', name: 'js_error', url: 'https://example.com/a', props: { message: 'x is not defined', class: 'ReferenceError', line: 3 } },
                    { type: 'vital', url: 'https://example.com/a', props: { lcp: 1200 } },
                    { type: 'presence', url: 42 },
                    'nonsense',
                    null,
                ],
            }),
            visitor,
        );
        await mettr.flush();

        expect(result).toEqual({ status: 202, body: { accepted: 4 } });
        expect(events(sent)).toEqual([
            { type: 'pageview', url: 'https://example.com/a', referrer: 'https://google.com/', ip: visitor.ip, user_agent: 'Mozilla/5.0', user_id: '42' },
            {
                type: 'error',
                name: 'js_error',
                url: 'https://example.com/a',
                props: { message: 'x is not defined', class: 'ReferenceError', line: 3 },
                ip: visitor.ip,
                user_agent: 'Mozilla/5.0',
                user_id: '42',
            },
            { type: 'vital', url: 'https://example.com/a', props: { lcp: 1200 }, ip: visitor.ip, user_agent: 'Mozilla/5.0', user_id: '42' },
            { type: 'presence', ip: visitor.ip, user_agent: 'Mozilla/5.0', user_id: '42' },
        ]);
    });

    it('takes a single event, and at most 20', () => {
        const { mettr } = client();

        expect(mettr.proxyEvents(JSON.stringify({ key: 'pk_test', type: 'event', name: 'x' }), {}).body).toEqual({ accepted: 1 });
        expect(
            mettr.proxyEvents(JSON.stringify({ key: 'pk_test', events: Array.from({ length: 30 }, () => ({ type: 'event', name: 'x' })) }), {}).body,
        ).toEqual({ accepted: 20 });
    });

    it('refuses another key, no key, a broken body and a body too large', () => {
        const { mettr } = client();

        expect(mettr.proxyEvents(JSON.stringify({ key: 'pk_other', type: 'event' }), {}).status).toBe(403);
        expect(mettr.proxyEvents('{nope', {}).status).toBe(403);
        expect(mettr.proxyEvents('"pk_test"', {}).status).toBe(403);
        expect(client({ publicKey: '' }).mettr.proxyEvents(JSON.stringify({ key: '' }), {}).status).toBe(403);
        expect(mettr.proxyEvents(`{"key":"pk_test","x":"${'a'.repeat(70000)}"}`, {})).toEqual({ status: 413, body: { message: 'The body is too large.' } });
    });

    it('answers fetch requests under its path, and nothing else', async () => {
        const { mettr } = client();

        const script = await mettr.handleProxy(new Request('https://example.com/_live/script.js'), {});
        expect(script!.headers.get('content-type')).toBe('application/javascript; charset=utf-8');
        expect(await script!.text()).toBe('/* s */');

        const posted = await mettr.handleProxy(
            new Request('https://example.com/_live/events', { method: 'POST', body: JSON.stringify({ key: 'pk_test', type: 'event', name: 'x' }) }),
            {},
        );
        expect(posted!.status).toBe(202);
        expect(await posted!.json()).toEqual({ accepted: 1 });

        expect(await mettr.handleProxy(new Request('https://example.com/pricing'), {})).toBeNull();
        expect(await client({ proxyPath: null }).mettr.handleProxy(new Request('https://example.com/_live/script.js'), {})).toBeNull();
    });
});
