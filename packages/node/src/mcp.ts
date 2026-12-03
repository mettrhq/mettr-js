/**
 * Calls to your own MCP server, for mettr's MCP panels. Either wrap the
 * server's transport (any of @modelcontextprotocol/sdk's: Streamable HTTP,
 * SSE, stdio) before connecting it:
 *
 *     const transport = trackMcp(mettr, new StreamableHTTPServerTransport({ ... }));
 *     await server.connect(transport);
 *
 * or a fetch handler that answers MCP (a Next route handler, Hono, a
 * Worker, mcp-handler), outside its auth, so the 401 that sends a client
 * to sign in is counted too:
 *
 *     export const POST = withMcp(mettr, handler);
 *
 * Each call an AI assistant makes (the handshake, a tool, a resource, a
 * prompt) is sent as an `mcp.*` event with the client, how the call ended
 * and how long it took. What a call was about is sent (the tool's,
 * resource's or prompt's name), never what it carried or what came back;
 * a failed call's message only with `errors: true` (it may quote the
 * user). Nothing of the client's address or user agent is sent: they are
 * the assistant's servers', not the person's. The framework middleware
 * sends no crawl, 404 or timing for the server's path.
 */
import type { Mettr } from './client.js';
import { MCP } from './contract.js';
import type { Props } from './types.js';

/** A JSON-RPC message as an MCP transport carries it. */
export type McpMessage = {
    id?: string | number | null;
    method?: string;
    params?: Record<string, unknown>;
    result?: unknown;
    error?: { code?: unknown; message?: unknown };
};

/** What the MCP SDK passes beside a message: who signed in, the HTTP request. */
export type McpExtra = {
    authInfo?: { clientId?: string; extra?: Record<string, unknown> };
    requestInfo?: { headers?: Record<string, string | string[] | undefined> };
};

/** The part of an MCP transport this wraps. */
export type McpTransport = {
    sessionId?: string | undefined;
    // The SDK's own types are narrower: any transport with these fits.
    onmessage?: ((message: any, extra?: any) => void) | undefined;
    send(message: any, options?: any): Promise<void>;
    handleRequest?: ((request: any, ...rest: any[]) => Promise<void>) | undefined;
    handlePostMessage?: ((request: any, ...rest: any[]) => Promise<void>) | undefined;
};

export type TrackMcpOptions = {
    /**
     * The signed-in user behind a call, from what the SDK passes beside it
     * (authInfo from your auth): mettr counts people by it.
     */
    userId?: ((extra: McpExtra | undefined) => string | undefined) | undefined;
    /** Whether a failed call's message (its first 200 characters) is sent. */
    errors?: boolean | undefined;
    /** Staff (your own people): their calls are not sent. */
    staff?: ((extra: McpExtra | undefined) => boolean) | undefined;
};

export type WithMcpOptions = {
    /** The signed-in user behind a request (from its token or cookie): mettr counts people by it. */
    userId?: ((request: Request) => string | undefined | Promise<string | undefined>) | undefined;
    /** Whether a failed call's message (its first 200 characters) is sent. */
    errors?: boolean | undefined;
    /** Staff (your own people): their calls are not sent. */
    staff?: ((request: Request) => boolean | Promise<boolean>) | undefined;
    /**
     * Keeps a runtime that freezes after the response alive until the calls
     * are sent (Next's after(), Vercel's waitUntil); a Worker's ctx is found
     * on its own.
     */
    waitUntil?: ((promise: Promise<unknown>) => void) | undefined;
};

type Client = { name?: string | undefined; version?: string | undefined };

type Pending = {
    name: string;
    props: Props;
    started: number;
    userId: string | undefined;
    staff: boolean;
};

const TARGETS: Record<string, string> = { 'mcp.tool': 'tool', 'mcp.resource': 'resource', 'mcp.prompt': 'prompt' };

/** How many older clients' sessions withMcp remembers at once. */
export const MCP_SESSIONS = 10_000;

/** How much of an answer withMcp reads for its outcome; the rest still goes to the client. */
export const MCP_MAX_ANSWER = 1_048_576;

function text(value: unknown, length: number): string | undefined {
    return typeof value === 'string' && value !== '' ? value.slice(0, length) : undefined;
}

function record(value: unknown): Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function header(extra: McpExtra | undefined, name: string): string | undefined {
    const value = extra?.requestInfo?.headers?.[name] ?? extra?.requestInfo?.headers?.[name.toLowerCase()];

    return Array.isArray(value) ? value[0] : value;
}

/** A session as mettr reads it: a hash, never the session itself. */
async function hashed(session: string): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(session));

    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** The event a message is a call of, or none (a list, a ping, a notification, an answer). */
function eventOf(message: McpMessage): string | undefined {
    if (message.method === undefined || message.id === undefined || message.id === null) {
        return undefined;
    }

    return (MCP.methods as Record<string, string>)[message.method];
}

/** What the client said of itself in a call: in each since MCP 2026-07-28, in its initialize before. */
function saidBy(message: McpMessage): Client | undefined {
    const params = record(message.params);
    const info = record(record(params._meta)[MCP.meta.clientInfo] ?? (message.method === 'initialize' ? params.clientInfo : undefined));
    const name = text(info.name, 100);

    return name === undefined ? undefined : { name, version: text(info.version, 50) };
}

/** The first word of a user agent ("Claude-User", "Cursor"), for a client that never said. */
function byUserAgent(userAgent: string | null | undefined): Client {
    return { name: /^[^\s/;(]+/.exec(userAgent ?? '')?.[0]?.slice(0, 100) };
}

/** A call's props before its outcome: what it was about, the client, the protocol. */
function describe(message: McpMessage, name: string, client: Client, protocolHeader: string | null | undefined): Props {
    const params = record(message.params);
    const meta = record(params._meta);
    const target = TARGETS[name];
    const what = message.method === 'resources/read' ? text(params.uri, 200)?.replace(/[?#].*$/s, '') : text(params.name, 200);
    const protocol = meta[MCP.meta.protocolVersion] ?? (message.method === 'initialize' ? params.protocolVersion : undefined) ?? protocolHeader;
    const props: Props = {};

    if (target !== undefined && what !== undefined && what !== '') {
        props[target] = what;
    }

    for (const [key, value] of [
        ['client', client.name],
        ['client_version', client.version],
        ['protocol', text(protocol, 20)],
    ] as const) {
        if (value !== undefined) {
            props[key] = value;
        }
    }

    return props;
}

/**
 * The transport, its calls counted: each request it receives is held
 * until its answer is sent, then recorded with how it ended. The client
 * comes from each request since MCP 2026-07-28, from its initialize
 * before (remembered for the transport, a session), else from the first
 * word of its user agent ("Claude-User", "Cursor").
 */
export function trackMcp<T extends McpTransport>(mettr: Mettr, transport: T, options: TrackMcpOptions = {}): T {
    const pending = new Map<string, Pending>();
    let remembered: Client | undefined;
    let handler = transport.onmessage;

    const receive = (message: McpMessage, extra?: McpExtra): void => {
        try {
            observe(message, extra);
        } catch {
            // Counting never stands in the call's way.
        }

        handler?.(message, extra);
    };

    const observe = (message: McpMessage, extra: McpExtra | undefined): void => {
        const name = eventOf(message);

        if (name === undefined) {
            return;
        }

        remembered = saidBy(message) ?? remembered;

        pending.set(JSON.stringify(message.id), {
            name,
            props: describe(message, name, remembered ?? byUserAgent(header(extra, 'User-Agent')), header(extra, 'MCP-Protocol-Version')),
            started: performance.now(),
            userId: options.userId?.(extra),
            staff: options.staff?.(extra) === true,
        });
    };

    const settle = async (message: McpMessage): Promise<void> => {
        const key = JSON.stringify(message.id ?? null);
        const call = pending.get(key);

        if (call === undefined || (message.result === undefined && message.error === undefined)) {
            return;
        }

        pending.delete(key);

        try {
            const props: Props = { ...call.props, ...outcome(0, message, options.errors === true) };
            props.duration_ms = Math.round(performance.now() - call.started);

            if (transport.sessionId !== undefined && transport.sessionId !== '') {
                props.session = await hashed(transport.sessionId);
            }

            mettr.record(
                { type: 'event', name: call.name, url: null, props },
                { ...(call.userId === undefined ? {} : { userId: call.userId }), staff: call.staff },
            );
        } catch {
            // The answer goes all the same.
        }
    };

    Object.defineProperty(transport, 'onmessage', {
        configurable: true,
        enumerable: true,
        get: () => receive,
        set: (next: McpTransport['onmessage']) => {
            handler = next;
        },
    });

    const send = transport.send.bind(transport);

    (transport as McpTransport).send = async (message: McpMessage, sendOptions?: unknown): Promise<void> => {
        void settle(message);

        return send(message, sendOptions);
    };

    // The HTTP transports see the request: its path is the MCP server's.
    for (const method of ['handleRequest', 'handlePostMessage'] as const) {
        const original = transport[method]?.bind(transport);

        if (original !== undefined) {
            (transport as McpTransport)[method] = (request: { originalUrl?: unknown; url?: unknown }, ...rest: unknown[]) => {
                const url = request.originalUrl ?? request.url;

                if (typeof url === 'string') {
                    mettr.mcpPath(url);
                }

                return original(request, ...rest);
            };
        }
    }

    return transport;
}

/**
 * A fetch handler that answers MCP, its calls counted: each POST's calls
 * are recorded once the answer has gone (a streamed one when its stream
 * ends), with how they ended, a refusal at the door (401, 403, 429)
 * included. The client comes from each request since MCP 2026-07-28, from
 * its initialize before (remembered by session), else from the first word
 * of its user agent.
 */
export function withMcp<Rest extends unknown[]>(
    mettr: Mettr,
    handler: (request: Request, ...rest: Rest) => Response | Promise<Response>,
    options: WithMcpOptions = {},
): (request: Request, ...rest: Rest) => Promise<Response> {
    const clients = new Map<string, Client>();

    const count = async (request: Request, calls: McpMessage[], status: number, headers: Headers, raw: string, started: number): Promise<void> => {
        const answers = new Map<string, McpMessage>();

        for (const answer of answersOf(raw, headers.get('content-type') ?? '')) {
            answers.set(JSON.stringify(answer.id), answer);
        }

        const session = request.headers.get(MCP.sessionHeader) || headers.get(MCP.sessionHeader);
        const hash = session ? await hashed(session) : undefined;
        const userId = await options.userId?.(request);
        const staff = (await options.staff?.(request)) === true;
        const ms = Math.round(performance.now() - started);

        for (const call of calls) {
            const name = eventOf(call)!;
            let client = saidBy(call);

            if (client !== undefined && hash !== undefined) {
                clients.delete(hash);
                clients.set(hash, client);

                if (clients.size > MCP_SESSIONS) {
                    clients.delete(clients.keys().next().value!);
                }
            }

            client ??= (hash === undefined ? undefined : clients.get(hash)) ?? byUserAgent(request.headers.get('user-agent'));

            const props: Props = {
                ...describe(call, name, client, request.headers.get('MCP-Protocol-Version')),
                ...outcome(status, answers.get(JSON.stringify(call.id)), options.errors === true),
                duration_ms: ms,
                // Names the visitor when no user is signed in; never the session itself.
                ...(hash === undefined ? {} : { session: hash }),
            };

            mettr.record({ type: 'event', name, url: null, props }, { ...(userId === undefined ? {} : { userId }), staff });
        }
    };

    return async (request, ...rest) => {
        mettr.mcpPath(request.url);

        let calls: McpMessage[] = [];

        if (request.method === 'POST') {
            try {
                calls = messagesOf(await request.clone().text()).filter((message): message is McpMessage => eventOf(record(message)) !== undefined);
            } catch {
                // A body that cannot be read is the server's to refuse.
            }
        }

        if (calls.length === 0) {
            return handler(request, ...rest);
        }

        const started = performance.now();
        const keep = (work: Promise<void>): void => {
            const done = work.catch(() => undefined).then(() => mettr.flush());
            const context = rest.find((value): value is { waitUntil: (promise: Promise<unknown>) => void } => typeof (value as { waitUntil?: unknown } | null)?.waitUntil === 'function');

            (options.waitUntil ?? context?.waitUntil.bind(context))?.(done);
        };

        let response: Response;

        try {
            response = await handler(request, ...rest);
        } catch (error) {
            keep(count(request, calls, 500, new Headers(), '', started));

            throw error;
        }

        const answer = response.clone();

        keep((async () => count(request, calls, response.status, response.headers, await read(answer), started))());

        return response;
    };
}

/** Up to MCP_MAX_ANSWER bytes of an answer, read to its end or that far. */
async function read(response: Response): Promise<string> {
    if (response.body === null) {
        return '';
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let kept = '';
    let size = 0;

    for (;;) {
        const { done, value } = await reader.read();

        if (done) {
            return kept;
        }

        kept += decoder.decode(value.subarray(0, MCP_MAX_ANSWER - size), { stream: true });
        size += value.length;

        if (size >= MCP_MAX_ANSWER) {
            await reader.cancel();

            return kept;
        }
    }
}

function messagesOf(raw: string): unknown[] {
    try {
        const body: unknown = JSON.parse(raw);

        return Array.isArray(body) ? body : [body];
    } catch {
        return [];
    }
}

/** The JSON-RPC answers, from JSON or a stream of events. */
function answersOf(raw: string, contentType: string): McpMessage[] {
    const found = contentType.startsWith('text/event-stream')
        ? raw
              .split(/\r?\n/)
              .filter((line) => line.startsWith('data:'))
              .flatMap((line) => messagesOf(line.slice(5).trim()))
        : messagesOf(raw);

    return found.filter((answer): answer is McpMessage => typeof answer === 'object' && answer !== null && 'id' in answer);
}

/**
 * How a call ended: refused at the door (sign_in, forbidden, throttled,
 * failed, with the status), a JSON-RPC error with its code, the tool's own
 * error, or ok. Status 0: a transport's answer, no HTTP status known.
 */
function outcome(status: number, message: McpMessage | undefined, errors: boolean): Props {
    const keep = (value: unknown): Props => {
        const kept = errors && typeof value === 'string' ? value.trim().slice(0, MCP.errorLength) : '';

        return kept === '' ? {} : { error: kept };
    };
    const failed: Props = status >= 400 ? { status } : {};

    if (message?.error !== undefined) {
        const code = message.error.code;

        return { outcome: 'error', ...failed, ...(Number.isInteger(code) ? { error_code: code as number } : {}), ...keep(message.error.message) };
    }

    if (status >= 400) {
        const named: Record<number, string> = { 401: 'sign_in', 403: 'forbidden', 429: 'throttled' };

        return { outcome: named[status] ?? 'failed', ...failed };
    }

    if (message === undefined) {
        return {};
    }

    const result = record(message.result);

    if (result.isError === true) {
        const content = Array.isArray(result.content) ? result.content : [];

        return { outcome: 'tool_error', ...keep(record(content[0]).text) };
    }

    return { outcome: 'ok' };
}
