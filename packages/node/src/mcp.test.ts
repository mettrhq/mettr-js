import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { client, events } from '../test/fake';
import { MCP_MAX_ANSWER, MCP_SESSIONS, trackMcp, withMcp } from './mcp';
import type { McpExtra, McpMessage } from './mcp';

/**
 * A stand-in for the MCP SDK's transports: what the server sets as
 * onmessage is called for each message the client sends, and send() takes
 * the server's answers.
 */
class FakeTransport {
    sessionId: string | undefined = undefined;
    onmessage?: ((message: McpMessage, extra?: McpExtra) => void) | undefined = undefined;
    sent: McpMessage[] = [];

    async send(message: McpMessage): Promise<void> {
        this.sent.push(message);
    }
}

const META = {
    _meta: {
        'io.modelcontextprotocol/clientInfo': { name: 'claude-ai', version: '1.0.0' },
        'io.modelcontextprotocol/protocolVersion': '2026-07-28',
    },
};

const ASSISTANT: McpExtra = { requestInfo: { headers: { 'user-agent': 'Claude-User (claude-code/2.1)' } } };

/** A server that answers every request after a tick, as the SDK does. */
function serve(transport: FakeTransport, answer: (message: McpMessage) => McpMessage = (message) => ({ id: message.id!, result: { content: [] } })) {
    const seen: McpMessage[] = [];

    transport.onmessage = (message) => {
        seen.push(message);

        if (message.id !== undefined) {
            void transport.send({ jsonrpc: '2.0', ...answer(message) } as McpMessage);
        }
    };

    return seen;
}

async function settled(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('trackMcp', () => {
    it('sends a tool call with its client, outcome and time, never what it carried', async () => {
        const { mettr, sent } = client();
        const transport = trackMcp(mettr, new FakeTransport(), { userId: (extra) => extra?.authInfo?.extra?.userId as string });
        const seen = serve(transport);

        transport.onmessage!(
            { id: 1, method: 'tools/call', params: { name: 'validate_xml', arguments: { xml: '<secret/>' }, ...META } },
            { ...ASSISTANT, authInfo: { extra: { userId: '7' } } },
        );
        await settled();
        await mettr.flush();

        expect(seen).toHaveLength(1);
        expect(transport.sent).toHaveLength(1);
        expect(events(sent)).toHaveLength(1);
        expect(events(sent)[0]).toMatchObject({
            type: 'event',
            name: 'mcp.tool',
            user_id: '7',
            props: { tool: 'validate_xml', client: 'claude-ai', client_version: '1.0.0', protocol: '2026-07-28', outcome: 'ok' },
        });
        expect(events(sent)[0]).not.toHaveProperty('ip');
        expect(events(sent)[0]).not.toHaveProperty('user_agent');
        expect(events(sent)[0]).not.toHaveProperty('url');
        expect(typeof (events(sent)[0]!.props as { duration_ms: unknown }).duration_ms).toBe('number');
        expect(JSON.stringify(events(sent))).not.toContain('secret');
    });

    it('names each kind of call, and leaves lists, pings and notifications out', async () => {
        const { mettr, sent } = client();
        const transport = trackMcp(mettr, new FakeTransport());
        serve(transport);

        for (const message of [
            { id: 1, method: 'server/discover', params: META },
            { id: 2, method: 'resources/read', params: { uri: 'docs://schemas/ubl?token=abc#part', ...META } },
            { id: 3, method: 'prompts/get', params: { name: 'review', ...META } },
            { id: 4, method: 'tools/list', params: META },
            { id: 5, method: 'ping' },
            { method: 'notifications/initialized' },
            { id: null, method: 'tools/call', params: { name: 'a' } },
            { id: 6, method: 'tools/call', params: { name: '', ...META } },
        ] as McpMessage[]) {
            transport.onmessage!(message);
        }

        await settled();
        await mettr.flush();

        expect(events(sent).map((event) => event.name)).toEqual(['mcp.connect', 'mcp.resource', 'mcp.prompt', 'mcp.tool']);
        expect(events(sent)[1]!.props).toMatchObject({ resource: 'docs://schemas/ubl' });
        expect(events(sent)[2]!.props).toMatchObject({ prompt: 'review' });
        expect(events(sent)[3]!.props).not.toHaveProperty('tool');
    });

    it("tells a tool's own error and a json-rpc error, keeping messages only when told to", async () => {
        for (const errors of [false, true]) {
            const { mettr, sent } = client();
            const transport = trackMcp(mettr, new FakeTransport(), { errors });
            serve(transport, (message) =>
                message.id === 1
                    ? { id: 1, result: { isError: true, content: [{ type: 'text', text: '  Schema "secret.xsd" not found.  ' }] } }
                    : message.id === 2
                      ? { id: 2, error: { code: -32602, message: 'x'.repeat(300) } }
                      : message.id === 3
                        ? { id: 3, error: { code: 'odd' } }
                        : { id: 4, result: { isError: true } },
            );

            for (const id of [1, 2, 3, 4]) {
                transport.onmessage!({ id, method: 'tools/call', params: { name: 'a', ...META } });
            }

            await settled();
            await mettr.flush();

            const props = events(sent).map((event) => event.props as Record<string, unknown>);

            expect(props[0]).toMatchObject({ outcome: 'tool_error' });
            expect(props[1]).toMatchObject({ outcome: 'error', error_code: -32602 });
            expect(props[2]).toMatchObject({ outcome: 'error' });
            expect(props[2]).not.toHaveProperty('error_code');
            expect(props[3]).toMatchObject({ outcome: 'tool_error' });
            expect(props[3]).not.toHaveProperty('error');

            if (errors) {
                expect(props[0]!.error).toBe('Schema "secret.xsd" not found.');
                expect(props[1]!.error).toHaveLength(200);
            } else {
                expect(props[0]).not.toHaveProperty('error');
                expect(props[1]).not.toHaveProperty('error');
            }
        }
    });

    it("remembers an older client from its initialize for the session, sending a hash of the session", async () => {
        const { mettr, sent } = client();
        const transport = trackMcp(mettr, new FakeTransport());
        transport.sessionId = 'session-1';
        serve(transport);

        transport.onmessage!({ id: 1, method: 'initialize', params: { clientInfo: { name: 'Cursor', version: '1.7' }, protocolVersion: '2025-06-18' } });
        transport.onmessage!(
            { id: 2, method: 'tools/call', params: { name: 'a' } },
            { requestInfo: { headers: { 'MCP-Protocol-Version': ['2025-06-18'] } } },
        );
        // Hashing the session is async (crypto.subtle): a busy machine needs more than a tick.
        await vi.waitFor(async () => {
            await mettr.flush();
            expect(events(sent)).toHaveLength(2);
        });

        const hash = createHash('sha256').update('session-1').digest('hex');

        expect(events(sent)[0]!.props).toMatchObject({ client: 'Cursor', client_version: '1.7', protocol: '2025-06-18', session: hash });
        expect(events(sent)[1]!.props).toMatchObject({ client: 'Cursor', client_version: '1.7', protocol: '2025-06-18', session: hash });
        expect(JSON.stringify(events(sent))).not.toContain('session-1');
    });

    it('names a client that never said by its user agent, or not at all', async () => {
        const { mettr, sent } = client();
        const transport = trackMcp(mettr, new FakeTransport());
        serve(transport);

        transport.onmessage!({ id: 1, method: 'tools/call', params: { name: 'a' } }, ASSISTANT);
        transport.onmessage!({ id: 2, method: 'tools/call', params: { name: 'a', _meta: { 'io.modelcontextprotocol/clientInfo': { name: '' } } } });
        await settled();
        await mettr.flush();

        expect(events(sent)[0]!.props).toMatchObject({ client: 'Claude-User' });
        expect(events(sent)[1]!.props).not.toHaveProperty('client');
    });

    it('records an answer once, and nothing for one it never asked', async () => {
        const { mettr, sent } = client();
        const transport = trackMcp(mettr, new FakeTransport());
        serve(transport);

        transport.onmessage!({ id: 1, method: 'tools/call', params: { name: 'a' } });
        await transport.send({ id: 1, result: {} });
        await transport.send({ id: 9, result: {} });
        await transport.send({ method: 'notifications/progress' });
        await settled();
        await mettr.flush();

        expect(events(sent)).toHaveLength(1);
    });

    it('wraps a handler set before it, and sends nothing for staff', async () => {
        const { mettr, sent } = client();
        const transport = new FakeTransport();
        const seen: McpMessage[] = [];
        transport.onmessage = (message) => {
            seen.push(message);
            void transport.send({ id: message.id!, result: {} });
        };

        trackMcp(mettr, transport, { staff: () => true });
        transport.onmessage!({ id: 1, method: 'tools/call', params: { name: 'a' } });
        await settled();
        await mettr.flush();

        expect(seen).toHaveLength(1);
        expect(events(sent)).toEqual([]);
    });

    it('never stands in the call\'s way when counting fails', async () => {
        const { mettr, sent } = client();
        const transport = trackMcp(mettr, new FakeTransport(), {
            userId: () => {
                throw new Error('no user');
            },
        });
        const seen = serve(transport);
        const unhandled = trackMcp(mettr, new FakeTransport());

        transport.onmessage!({ id: 1, method: 'tools/call', params: { name: 'a' } });
        unhandled.onmessage!({ id: 1, method: 'tools/call', params: { name: 'a' } });
        // A client's own answer (to a sampling request) is no call.
        transport.onmessage!({ id: 7, result: {} });

        const failing = trackMcp(mettr, new FakeTransport());
        serve(failing);
        vi.spyOn(mettr, 'record').mockImplementation(() => {
            throw new Error('full');
        });
        failing.onmessage!({ id: 1, method: 'tools/call', params: { name: 'a' } });

        await settled();
        await mettr.flush();

        expect(seen).toHaveLength(2);
        expect(failing.sent).toHaveLength(1);
        expect(events(sent)).toEqual([]);
    });
});

describe('the MCP server path', () => {
    const crawler = (url: string) => ({ status: 200, ms: 1, route: undefined, visitor: { url, userAgent: 'Claude-User (claude-code/2.1)' } });

    it('sends no crawl, 404 or timing for the path a transport answers on', async () => {
        const { mettr, sent } = client({ random: () => 0 });
        const transport = new FakeTransport() as FakeTransport & { handleRequest: (request: unknown) => Promise<void>; handlePostMessage: (request: unknown) => Promise<void> };
        const handled: unknown[] = [];
        transport.handleRequest = async (request) => {
            handled.push(request);
        };
        transport.handlePostMessage = async (request) => {
            handled.push(request);
        };
        trackMcp(mettr, transport);

        await transport.handleRequest({ originalUrl: '/mcp?session=1', url: '/?session=1' });
        await transport.handlePostMessage({ url: '/messages' });
        await transport.handleRequest({});
        mettr.finished(crawler('https://example.com/mcp'));
        mettr.finished(crawler('https://example.com/messages'));
        mettr.finished(crawler('https://example.com/pricing'));
        await mettr.flush();

        expect(handled).toHaveLength(3);
        expect(events(sent).map((event) => [event.type, event.url])).toEqual([
            ['crawl', 'https://example.com/pricing'],
            ['event', 'https://example.com/pricing'],
        ]);
    });

    it('notes only so many paths', async () => {
        const { mettr, sent } = client();

        for (let n = 0; n <= 100; n++) {
            mettr.mcpPath(`/mcp/${n}`);
        }
        mettr.finished(crawler('/mcp/99'));
        mettr.finished(crawler('/mcp/100'));
        await mettr.flush();

        expect(events(sent).map((event) => event.url)).toEqual(['/mcp/100']);
    });
});

describe('withMcp', () => {
    const UA = 'Claude-User (claude-code/2.1; +https://support.anthropic.com/)';

    function call(body: unknown, headers: Record<string, string> = {}): Request {
        return new Request('https://example.com/mcp', {
            method: 'POST',
            headers: { 'user-agent': UA, 'content-type': 'application/json', ...headers },
            body: JSON.stringify(body),
        });
    }

    function answer(id: unknown = 1, result: unknown = { content: [] }, init: ResponseInit = {}): Response {
        return Response.json({ jsonrpc: '2.0', id, result }, init);
    }

    /** Runs the wrapped handler as a Worker would and waits for what it keeps alive. */
    async function run(handler: (request: Request, ctx: { waitUntil(promise: Promise<unknown>): void }) => Promise<Response>, request: Request) {
        const kept: Promise<unknown>[] = [];
        const response = await handler(request, { waitUntil: (promise) => kept.push(promise) });
        await response.text();
        await Promise.all(kept);

        return { response, kept };
    }

    const tool = () => call({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'a' } });

    it('sends a tool call with its client, outcome and time, never what it carried', async () => {
        const { mettr, sent } = client();
        let seen = '';
        const handler = withMcp(
            mettr,
            async (request: Request) => {
                seen = await request.text();

                return answer();
            },
            { userId: (request) => (request.headers.get('authorization') === 'Bearer t' ? '7' : undefined) },
        );

        const { kept } = await run(
            handler,
            call({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'validate_xml', arguments: { xml: '<secret/>' }, ...META } }, { authorization: 'Bearer t' }),
        );

        expect(kept).toHaveLength(1);
        expect(seen).toContain('<secret/>');
        expect(events(sent)).toEqual([
            {
                type: 'event',
                name: 'mcp.tool',
                user_id: '7',
                props: { tool: 'validate_xml', client: 'claude-ai', client_version: '1.0.0', protocol: '2026-07-28', outcome: 'ok', duration_ms: expect.any(Number) },
            },
        ]);
        expect(JSON.stringify(events(sent))).not.toContain('secret');
    });

    it('tells a call refused at the door, and a json-rpc error with its code', async () => {
        const { mettr, sent } = client();
        let status = 401;
        const handler = withMcp(
            mettr,
            async () => (status === 400 ? Response.json({ jsonrpc: '2.0', id: 1, error: { code: -32602, message: ' Bad. ' } }, { status }) : new Response(null, { status })),
            { errors: true },
        );
        const connect = () => call({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { clientInfo: { name: 'claude-ai', version: '0.1' }, protocolVersion: '2025-06-18' } });

        for (status of [401, 403, 429, 502, 400]) {
            await run(handler, connect());
        }

        expect(events(sent).map((event) => event.props)).toEqual([
            { client: 'claude-ai', client_version: '0.1', protocol: '2025-06-18', outcome: 'sign_in', status: 401, duration_ms: expect.any(Number) },
            expect.objectContaining({ outcome: 'forbidden', status: 403 }),
            expect.objectContaining({ outcome: 'throttled', status: 429 }),
            expect.objectContaining({ outcome: 'failed', status: 502 }),
            expect.objectContaining({ outcome: 'error', status: 400, error_code: -32602, error: 'Bad.' }),
        ]);
    });

    it('reads a streamed answer to its end, and goes without an outcome when it cannot', async () => {
        const { mettr, sent } = client();
        let answers: () => Response = () => new Response(null, { status: 202 });
        const after: Promise<unknown>[] = [];
        const handler = withMcp(mettr, async () => answers(), { waitUntil: (promise) => after.push(promise) });
        const outcomes: unknown[] = [];
        const next = async () => {
            const response = await handler(tool());
            await response.text();
            await Promise.all(after);
            outcomes.push((events(sent).at(-1)!.props as Record<string, unknown>).outcome);
        };

        answers = () =>
            new Response(
                new ReadableStream({
                    start(controller) {
                        controller.enqueue(new TextEncoder().encode(': ping\r\n\r\n'));
                        controller.enqueue(new TextEncoder().encode(`event: message\r\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: 1, result: { isError: true } })}\r\n\r\n`));
                        controller.close();
                    },
                }),
                { headers: { 'content-type': 'text/event-stream' } },
            );
        await next();
        answers = () => new Response(null, { status: 202 });
        await next();
        answers = () => new Response('[1, {"result": {}}, {"id": 9, "result": {}}]');
        await next();
        answers = () => new Response(' '.repeat(MCP_MAX_ANSWER) + JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }));
        await next();

        expect(outcomes).toEqual(['tool_error', undefined, undefined, undefined]);
    });

    it('passes other requests on untouched', async () => {
        const { mettr, sent } = client();
        const handler = withMcp(mettr, async (request: Request) => new Response(request.method));
        const broken = new Request('https://example.com/mcp', {
            method: 'POST',
            body: new ReadableStream({
                start(controller) {
                    controller.error(new Error('gone'));
                },
            }),
            duplex: 'half',
        } as RequestInit);

        expect(await (await handler(new Request('https://example.com/mcp'))).text()).toBe('GET');
        await handler(call({ jsonrpc: '2.0', id: 1, method: 'tools/list' }));
        await handler(call({ jsonrpc: '2.0', method: 'notifications/initialized' }));
        await handler(call('not a message'));
        await handler(broken);
        await mettr.flush();

        expect(events(sent)).toEqual([]);
    });

    it('counts a call the handler threw on, and throws it on', async () => {
        const { mettr, sent } = client();
        const handler = withMcp(mettr, async (_request: Request, _ctx: { waitUntil(promise: Promise<unknown>): void }): Promise<Response> => {
            throw new Error('secret');
        });
        const kept: Promise<unknown>[] = [];

        await expect(handler(tool(), { waitUntil: (promise: Promise<unknown>) => kept.push(promise) })).rejects.toThrow('secret');
        await Promise.all(kept);

        expect(events(sent).map((event) => event.props)).toEqual([expect.objectContaining({ outcome: 'failed', status: 500 })]);
    });

    it('remembers an older client by its session, sending a hash of it, never the session', async () => {
        const { mettr, sent } = client();
        const handler = withMcp(mettr, async (request: Request) => answer(1, {}, { headers: request.headers.has('mcp-session-id') ? {} : { 'mcp-session-id': 'session-1' } }));

        await run(handler, call({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { clientInfo: { name: 'Cursor', version: '1.7' }, protocolVersion: '2025-06-18' } }));
        await run(handler, call({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'a' } }, { 'mcp-session-id': 'session-1', 'mcp-protocol-version': '2025-06-18' }));

        const session = createHash('sha256').update('session-1').digest('hex');

        expect(events(sent).map((event) => event.props)).toEqual([
            expect.objectContaining({ client: 'Cursor', client_version: '1.7', protocol: '2025-06-18', session }),
            expect.objectContaining({ client: 'Cursor', client_version: '1.7', protocol: '2025-06-18', session }),
        ]);
        expect(JSON.stringify(events(sent))).not.toContain('session-1');
    });

    it('remembers only so many sessions', async () => {
        const { mettr, sent } = client();
        const handler = withMcp(mettr, async () => new Response(null, { status: 202 }));
        const initialize = (session: string) => call({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { clientInfo: { name: `client-${session}` } } }, { 'mcp-session-id': session });

        for (let n = 0; n <= MCP_SESSIONS; n++) {
            await run(handler, initialize(String(n)));
        }
        await run(handler, initialize('1'));
        await run(handler, call({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'a' } }, { 'mcp-session-id': '0' }));
        await run(handler, call({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'a' } }, { 'mcp-session-id': '1' }));

        expect(
            events(sent)
                .slice(-2)
                .map((event) => (event.props as Record<string, unknown>).client),
        ).toEqual(['Claude-User', 'client-1']);
    }, 60_000);

    it('sends nothing for staff, and never stands in the way when counting fails', async () => {
        const { mettr, sent } = client();
        const staff = withMcp(mettr, async () => answer(), { staff: async () => true });
        const failing = withMcp(mettr, async () => answer(), {
            userId: () => {
                throw new Error('no user');
            },
        });

        await run(staff, tool());
        const { response } = await run(failing, tool());
        // No runtime to keep alive: the client's own timer sends.
        await (await withMcp(mettr, async () => answer())(tool())).text();

        expect(response.status).toBe(200);
        expect(events(sent)).toEqual([]);
    });
});
