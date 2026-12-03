import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { client, events } from '../test/fake';
import type { Mettr } from './client';
import { type ExpressRequest, mettrErrorHandler, mettrMiddleware } from './express';

let close: (() => void) | undefined;

afterEach(() => close?.());

async function serve(mettr: Mettr, setup: (app: express.Express) => void = () => {}): Promise<string> {
    const app = express();
    setup(app);
    app.use(
        mettrMiddleware(mettr, {
            user: (request) => (request.headers['x-user'] as string | undefined),
            staff: (request) => request.headers['x-staff'] === '1',
        }),
    );
    app.get('/posts/:id', (_request, response) => {
        response.send('post');
    });
    app.get('/boom', () => {
        throw new SyntaxError('broken');
    });
    app.use(mettrErrorHandler(mettr, { user: (request: ExpressRequest) => request.headers['x-user'] as string | undefined }));
    app.use(mettrErrorHandler(mettr));

    const server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    close = () => server.close();

    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe('express', () => {
    it('sends 404s, crawls and timings by route once the response finishes', async () => {
        const { mettr, sent } = client({ random: () => 0 });
        const base = await serve(mettr);

        await fetch(`${base}/nope?x=1`, { headers: { 'x-user': '42', 'user-agent': 'Mozilla/5.0' } });
        await fetch(`${base}/posts/1`, { headers: { 'user-agent': 'ClaudeBot/1.0' } });
        await fetch(`${base}/posts/2`, { headers: { 'x-staff': '1' } });
        await new Promise((resolve) => setTimeout(resolve, 20));
        await mettr.flush();

        expect(events(sent)).toMatchObject([
            { type: 'error', name: '404', url: `${base}/nope?x=1`, ip: '127.0.0.1', user_agent: 'Mozilla/5.0', user_id: '42' },
            { type: 'event', name: 'response_time', props: { route: '(none)', status: 404 } },
            { type: 'crawl', props: { status: 200 }, user_agent: 'ClaudeBot/1.0' },
            { type: 'event', name: 'response_time', props: { route: '/posts/:id', status: 200 } },
        ]);
    });

    it('reports exceptions by class and hands them on', async () => {
        const { mettr, sent } = client();
        const base = await serve(mettr);

        const response = await fetch(`${base}/boom`, { headers: { 'x-user': '42' } });
        await new Promise((resolve) => setTimeout(resolve, 20));
        await mettr.flush();

        expect(response.status).toBe(500);
        expect(events(sent)).toMatchObject([
            { type: 'error', name: 'exception', props: { class: 'SyntaxError' }, user_id: '42' },
            { type: 'error', name: 'exception', props: { class: 'SyntaxError' } },
        ]);
    });

    it('serves the proxy, from a stream or a body already parsed', async () => {
        const { mettr, sent } = client();
        const base = await serve(mettr);

        const script = await fetch(`${base}/_live/script.js`);
        expect(script.headers.get('cache-control')).toBe('public, max-age=3600');
        expect(await script.text()).toBe('/* s */');

        const posted = await fetch(`${base}/_live/events`, {
            method: 'POST',
            headers: { 'content-type': 'text/plain', 'x-user': '42' },
            body: JSON.stringify({ key: 'pk_test', type: 'pageview', url: 'https://example.com/' }),
        });
        expect(posted.status).toBe(202);
        expect(await posted.json()).toEqual({ accepted: 1 });

        const large = await fetch(`${base}/_live/events`, { method: 'POST', body: 'a'.repeat(200_000) });
        expect(large.status).toBe(413);

        await mettr.flush();
        expect(events(sent)).toMatchObject([{ type: 'pageview', url: 'https://example.com/', user_id: '42', ip: '127.0.0.1' }]);
    });

    it('reads a body a parser already read', async () => {
        for (const parser of [express.json(), express.text(), express.raw({ type: '*/*' })]) {
            const { mettr } = client();
            const base = await serve(mettr, (app) => app.use(parser));

            const posted = await fetch(`${base}/_live/events`, {
                method: 'POST',
                headers: { 'content-type': parser === undefined ? '' : 'application/json' },
                body: JSON.stringify({ key: 'pk_test', type: 'event', name: 'x' }),
            });

            expect(await posted.json()).toEqual({ accepted: 1 });
            close?.();
        }
    });

    it('reads https and the proxy\'s host from forwarded headers', async () => {
        const { mettr, sent } = client();
        const base = await serve(mettr);

        await fetch(`${base}/missing`, { headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'example.com' } });
        await new Promise((resolve) => setTimeout(resolve, 20));
        await mettr.flush();

        expect(events(sent)).toMatchObject([{ url: 'https://example.com/missing' }]);
    });

    it('leaves the proxy path to the app when there is none', async () => {
        const { mettr } = client({ proxyPath: null });
        const base = await serve(mettr);

        expect((await fetch(`${base}/_live/script.js`)).status).toBe(404);
        expect((await fetch(`${base}/_live/events`, { method: 'POST' })).status).toBe(404);
    });
});
