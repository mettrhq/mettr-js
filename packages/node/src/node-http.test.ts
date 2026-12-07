import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { client, events } from '../test/fake';
import { mettrMiddleware } from './express';
import { readBody, visitorFromNode } from './node-http';

function request(fields: Partial<IncomingMessage> & Record<string, unknown>): IncomingMessage {
    return { headers: {}, ...fields } as IncomingMessage;
}

describe('a node request', () => {
    it('gives its visitor from what it has', () => {
        expect(visitorFromNode(request({ socket: { encrypted: true, remoteAddress: '203.0.113.7' } as never, url: '/a' }), undefined, undefined, undefined)).toEqual({
            url: 'https://localhost/a',
            ip: '203.0.113.7',
        });

        expect(
            visitorFromNode(
                request({ headers: { 'user-agent': ['A', 'B'] as never, host: 'example.com', referer: 'https://example.com/docs' } as never, socket: undefined as never }),
                undefined,
                '42',
                true,
            ),
        ).toEqual({ url: 'http://example.com/', userAgent: 'A', referrer: 'https://example.com/docs', userId: '42', staff: true });
    });

    it('reads a body from a stream of strings or bytes, or as a parser left it', async () => {
        const stream = (chunks: (string | Uint8Array)[]) => Object.assign(Readable.from(chunks), { headers: {} }) as unknown as IncomingMessage;

        expect(await readBody(stream(['{"a":', '1}']))).toBe('{"a":1}');
        expect(await readBody(stream([new TextEncoder().encode('{}')]))).toBe('{}');
        expect(await readBody(Object.assign(stream([]), { body: new TextEncoder().encode('raw') }))).toBe('raw');
        expect(await readBody(Object.assign(stream([]), { body: 'text' }))).toBe('text');
        expect(await readBody(Object.assign(stream([]), { body: { a: 1 } }))).toBe('{"a":1}');
    });
});

describe('connect, or a bare node server', () => {
    it('takes the middleware too', async () => {
        const { mettr, sent } = client();
        const middleware = mettrMiddleware(mettr);
        const server = createServer((req: IncomingMessage, res: ServerResponse) => {
            middleware(req, res, () => {
                res.statusCode = 404;
                res.end();
            });
        });
        server.listen(0);
        await new Promise((resolve) => server.once('listening', resolve));

        try {
            const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
            await fetch(`${base}/nope`);
            const script = await fetch(`${base}/_live/script.js?v=1`);
            expect(await script.text()).toBe('/* s */');
        } finally {
            server.close();
        }

        await new Promise((resolve) => setTimeout(resolve, 20));
        await mettr.flush();
        expect(events(sent)).toMatchObject([{ type: 'error', name: '404', ip: '127.0.0.1' }]);
    });

    it('reads a request without a url as the root', () => {
        const { mettr } = client({ proxyPath: null });
        let called = false;

        mettrMiddleware(mettr)(
            request({ method: 'GET', socket: {} as never }) as never,
            { on: () => {} } as unknown as ServerResponse,
            () => {
                called = true;
            },
        );

        expect(called).toBe(true);
    });
});
