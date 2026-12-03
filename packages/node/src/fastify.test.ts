import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { client, events } from '../test/fake';
import type { Mettr } from './client';
import { mettrFastify } from './fastify';

async function app(mettr: Mettr) {
    const fastify = Fastify();
    await fastify.register(
        mettrFastify(mettr, {
            user: (request) => request.headers['x-user'] as string | undefined,
            staff: (request) => request.headers['x-staff'] === '1',
        }),
    );
    // Registered in a child context: the hooks still see it.
    await fastify.register(async (child) => {
        child.get('/posts/:id', async () => 'post');
        child.get('/boom', async () => {
            throw new EvalError('broken');
        });
    });

    return fastify;
}

describe('fastify', () => {
    it('sends 404s, crawls, exceptions and timings by route', async () => {
        const { mettr, sent } = client({ random: () => 0 });
        const fastify = await app(mettr);

        await fastify.inject({ url: '/nope', headers: { 'x-user': '42', 'user-agent': 'Mozilla/5.0' } });
        await fastify.inject({ url: '/posts/1', headers: { 'user-agent': 'PerplexityBot/1.0' } });
        await fastify.inject({ url: '/posts/1', headers: { 'x-staff': '1' } });
        await fastify.inject({ url: '/boom' });
        await mettr.flush();

        expect(events(sent)).toMatchObject([
            { type: 'error', name: '404', url: 'http://localhost:80/nope', user_id: '42', ip: '127.0.0.1' },
            { type: 'event', name: 'response_time', props: { route: '(none)', status: 404 } },
            { type: 'crawl', props: { status: 200 }, user_agent: 'PerplexityBot/1.0' },
            { type: 'event', name: 'response_time', props: { route: '/posts/:id', status: 200 } },
            { type: 'error', name: 'exception', props: { class: 'EvalError' } },
            { type: 'event', name: 'response_time', props: { route: '/boom', status: 500 } },
        ]);
    });

    it('serves the proxy', async () => {
        const { mettr, sent } = client();
        const fastify = await app(mettr);

        const script = await fastify.inject({ url: '/_live/script.js' });
        expect(script.headers['content-type']).toBe('application/javascript; charset=utf-8');
        expect(script.body).toBe('/* s */');

        const text = await fastify.inject({
            method: 'POST',
            url: '/_live/events',
            headers: { 'content-type': 'text/plain;charset=UTF-8', 'x-user': '42' },
            payload: JSON.stringify({ key: 'pk_test', type: 'pageview', url: 'https://example.com/' }),
        });
        expect(text.statusCode).toBe(202);

        const json = await fastify.inject({ method: 'POST', url: '/_live/events', payload: { key: 'pk_test', type: 'event', name: 'x' } });
        expect(json.json()).toEqual({ accepted: 1 });

        const empty = await fastify.inject({ method: 'POST', url: '/_live/events' });
        expect(empty.statusCode).toBe(403);

        const large = await fastify.inject({ method: 'POST', url: '/_live/events', headers: { 'content-type': 'text/plain' }, payload: 'a'.repeat(70_000) });
        expect(large.statusCode).toBe(413);

        await mettr.flush();
        expect(events(sent)).toMatchObject([
            { type: 'pageview', url: 'https://example.com/', user_id: '42' },
            { type: 'event', name: 'x' },
        ]);
    });

    it('adds no routes without a proxy path', async () => {
        const { mettr } = client({ proxyPath: null });
        const fastify = await app(mettr);

        expect((await fastify.inject({ url: '/_live/script.js' })).statusCode).toBe(404);
    });
});
