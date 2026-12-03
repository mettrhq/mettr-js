import { Mettr, type MettrOptions } from '@mettr/node';

/** The header the middleware hands the page: the request's full URL. */
export const URL_HEADER = 'x-mettr-url';

let shared: Mettr | undefined;

/**
 * The app's one client, from the environment (METTR_SECRET_KEY,
 * METTR_PUBLIC_KEY, METTR_ENABLED...). Serverless functions end with the
 * response, so it sends only when flushed: the middleware and the server
 * helpers flush after each response (waitUntil, after()).
 */
export function getMettr(options: MettrOptions = {}): Mettr {
    shared ??= new Mettr({ flushInterval: 0, ...options });

    return shared;
}

/** Forgets the shared client (tests, or settings changed at runtime). */
export function resetMettr(): void {
    shared = undefined;
}
