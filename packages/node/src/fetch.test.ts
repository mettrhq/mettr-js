import { describe, expect, it } from 'vitest';
import { client, events } from '../test/fake';
import { isMcpRequest, visitorFromRequest, withMettr } from './fetch';

describe('the visitor of a fetch request', () => {
    it('is read from its url and headers', () => {
        const request = new Request('https://example.com/a?b=1', {
            headers: { 'user-agent': 'Mozilla/5.0', 'x-forwarded-for': '198.51.100.9, 10.0.0.1', referer: 'https://example.com/' },
        });

        expect(visitorFromRequest(request, { userId: '42', staff: false })).toEqual({
            url: 'https://example.com/a?b=1',
            ip: '198.51.100.9',
            userAgent: 'Mozilla/5.0',
            referrer: 'https://example.com/',
            userId: '42',
            staff: false,
        });
    });

    it('trusts CF-Connecting-IP only from Cloudflare\'s relay', () => {
        const request = new Request('https://example.com/', { headers: { 'cf-connecting-ip': '203.0.113.7' } });

        expect(visitorFromRequest(request, { relay: '104.16.0.1' }).ip).toBe('203.0.113.7');
        expect(visitorFromRequest(request, { relay: '198.51.100.1' }).ip).toBe('198.51.100.1');
        expect(visitorFromRequest(request)).toEqual({ url: 'https://example.com/' });
    });
});

describe('withMettr', () => {
    it('serves the proxy and waits for the batch', async () => {
        const { mettr } = client();
        const waited: Promise<unknown>[] = [];
        const handler = withMettr(mettr, () => new Response('page'));

        const response = await handler(new Request('https://example.com/_live/script.js'), {}, { waitUntil: (promise) => waited.push(promise) });

        expect(await response.text()).toBe('/* s */');
        expect(waited).toHaveLength(1);
    });

    it('sends a 404 and a sampled timing, with the visitor and route the options give', async () => {
        const { mettr, sent } = client({ random: () => 0 });
        const handler = withMettr(mettr, () => new Response('gone', { status: 404 }), {
            visitor: async () => ({ userId: '7', relay: '198.51.100.9' }),
            route: () => '/posts/:id',
        });

        const response = await handler(new Request('https://example.com/posts/1'), {}, undefined);
        await mettr.flush();

        expect(response.status).toBe(404);
        expect(events(sent)).toMatchObject([
            { type: 'error', name: '404', url: 'https://example.com/posts/1', ip: '198.51.100.9', user_id: '7' },
            { type: 'event', name: 'response_time', props: { route: '/posts/:id', status: 404 } },
        ]);
    });

    it("sends a 404 with the page the visitor came from, never a timing's", async () => {
        const { mettr, sent } = client({ random: () => 0 });
        const handler = withMettr(mettr, () => new Response(null, { status: 404 }));

        await handler(new Request('https://example.com/old', { headers: { referer: 'https://example.com/docs' } }), {}, undefined);
        await mettr.flush();

        expect(events(sent).map((event) => [event.type, event.referrer])).toEqual([
            ['error', 'https://example.com/docs'],
            ['event', undefined],
        ]);
    });

    it('reports an exception, then lets it go on', async () => {
        const { mettr, sent } = client();
        const handler = withMettr(mettr, () => {
            throw new RangeError('boom');
        });

        await expect(handler(new Request('https://example.com/'), {}, {})).rejects.toThrow('boom');
        await mettr.flush();

        expect(events(sent)).toMatchObject([{ type: 'error', name: 'exception', props: { class: 'RangeError' } }]);
    });

    it("sends no crawl, 404 or timing for an MCP client's request, its exception still", async () => {
        const { mettr, sent } = client({ random: () => 0 });
        const assistant = { 'user-agent': 'Claude-User (claude-code/2.1)' };
        const answering = withMettr(mettr, () => new Response(null, { status: 404 }));
        const failing = withMettr(mettr, () => {
            throw new RangeError('boom');
        });

        await answering(new Request('https://example.com/mcp', { method: 'POST', headers: { ...assistant, accept: 'application/json, text/event-stream' } }), {}, {});
        await answering(new Request('https://example.com/mcp', { headers: { ...assistant, 'mcp-protocol-version': '2025-06-18' } }), {}, {});
        await expect(failing(new Request('https://example.com/mcp', { headers: { ...assistant, 'mcp-session-id': 's' } }), {}, {})).rejects.toThrow('boom');
        await answering(new Request('https://example.com/page', { headers: assistant }), {}, {});
        await mettr.flush();

        expect(events(sent).map((event) => [event.type, event.url])).toEqual([
            ['error', 'https://example.com/mcp'],
            ['crawl', 'https://example.com/page'],
            ['event', 'https://example.com/page'],
        ]);
        expect(isMcpRequest(new Request('https://example.com/', { headers: { accept: 'text/html' } }))).toBe(false);
    });
});
