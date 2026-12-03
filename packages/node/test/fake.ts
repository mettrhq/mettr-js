import { Mettr, type MettrOptions } from '../src/client';

export type Sent = { url: string; init: RequestInit; body: Record<string, unknown> | null };

/**
 * A fetch that answers as told and keeps what was sent; a function answer
 * may throw, as a network failure does.
 */
export function fakeFetch(answer: number | ((url: string) => Response) = 202) {
    const sent: Sent[] = [];
    const fetcher = (async (input: string | URL | Request, init: RequestInit = {}) => {
        const url = String(input);
        sent.push({ url, init, body: typeof init.body === 'string' ? JSON.parse(init.body) : null });

        return typeof answer === 'number' ? new Response('{}', { status: answer }) : answer(url);
    }) as typeof fetch;

    return { fetcher, sent };
}

/**
 * A client that is on, with both keys, sending only on flush(); mettr's
 * script, when asked for, is the one given.
 */
export function client(options: MettrOptions = {}, script = '/* s */') {
    const fake = fakeFetch((url) => (url.endsWith('/script.js') ? new Response(script) : new Response('{}', { status: 202 })));
    const mettr = new Mettr({
        secretKey: 'sk_test',
        publicKey: 'pk_test',
        enabled: true,
        flushInterval: 0,
        random: () => 1,
        fetch: fake.fetcher,
        ...options,
    });

    return { mettr, sent: fake.sent };
}

/** The events of everything sent to the events endpoint. */
export function events(sent: Sent[]): Record<string, unknown>[] {
    return sent
        .filter((item) => item.url.endsWith('/api/v1/events'))
        .flatMap((item) => (item.body?.events ?? []) as Record<string, unknown>[]);
}
