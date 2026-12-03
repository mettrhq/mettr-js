import { Mettr, type MettrOptions } from '@mettr/node';
/** The header the middleware hands the page: the request's full URL. */
export declare const URL_HEADER = "x-mettr-url";
/**
 * The app's one client, from the environment (METTR_SECRET_KEY,
 * METTR_PUBLIC_KEY, METTR_ENABLED...). Serverless functions end with the
 * response, so it sends only when flushed: the middleware and the server
 * helpers flush after each response (waitUntil, after()).
 */
export declare function getMettr(options?: MettrOptions): Mettr;
/** Forgets the shared client (tests, or settings changed at runtime). */
export declare function resetMettr(): void;
