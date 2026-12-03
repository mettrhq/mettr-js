import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { client, events } from '../test/fake';
import type { Mettr } from './client';
import { mettrHono } from './hono';

function app(mettr: Mettr) {
    const hono = new Hono();
    hono.use(
        mettrHono(mettr, {
            relay: (c) => c.req.header('x-relay'),
            user: async (c) => c.req.header('x-user'),
            staff: (c) => c.req.header('x-staff') === '1',
        }),
    );
    hono.get('/posts/:id', (c) => c.text('post'));
    hono.get('/boom', () => {
        throw new URIError('broken');
    });

    return hono;
}

describe('hono', () => {
    it('sends 404s, crawls, exceptions and timings by route', async () => {
        const { mettr, sent } = client({ random: () => 0 });
        const hono = app(mettr);

        await hono.request('https://example.com/nope', { headers: { 'x-user': '42', 'x-relay': '203.0.113.7', 'user-agent': 'Mozilla/5.0' } });
        await hono.request('https://example.com/posts/1', { headers: { 'user-agent': 'Applebot/0.1' } });
        await hono.request('https://example.com/posts/1', { headers: { 'x-staff': '1' } });
        await hono.request('https://example.com/boom');
        await mettr.flush();

        expect(events(sent)).toMatchObject([
            { type: 'error', name: '404', url: 'https://example.com/nope', ip: '203.0.113.7', user_id: '42' },
            { type: 'event', name: 'response_time', props: { route: '(none)', status: 404 } },
            { type: 'crawl', props: { status: 200 }, user_agent: 'Applebot/0.1' },
            { type: 'event', name: 'response_time', props: { route: '/posts/:id', status: 200 } },
            { type: 'error', name: 'exception', props: { class: 'URIError' } },
            { type: 'event', name: 'response_time', props: { route: '/boom', status: 500 } },
        ]);
    });

    it('serves the proxy and keeps a worker alive until the batch is sent', async () => {
        const { mettr, sent } = client();
        const hono = app(mettr);
        const waited: Promise<unknown>[] = [];
        const ctx = { waitUntil: (promise: Promise<unknown>) => waited.push(promise), passThroughOnException: () => {}, props: {} };

        const script = await hono.request('https://example.com/_live/script.js', {}, {}, ctx);
        expect(await script.text()).toBe('/* s */');

        const posted = await hono.request(
            'https://example.com/_live/events',
            { method: 'POST', body: JSON.stringify({ key: 'pk_test', type: 'pageview', url: 'https://example.com/' }) },
            {},
            ctx,
        );
        expect(await posted.json()).toEqual({ accepted: 1 });

        await hono.request('https://example.com/posts/1', {}, {}, ctx);

        expect(waited).toHaveLength(3);
        await Promise.all(waited);
        expect(events(sent)).toMatchObject([{ type: 'pageview', url: 'https://example.com/' }]);
    });
});
