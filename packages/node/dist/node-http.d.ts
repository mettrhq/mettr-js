import type { IncomingMessage } from 'node:http';
import type { Visitor } from './types.js';
/** The visitor as a Node request shows them. */
export declare function visitorFromNode(request: IncomingMessage & {
    originalUrl?: string;
}, relay: string | undefined, userId: string | undefined, staff: boolean | undefined): Visitor;
/**
 * The raw body of the proxy's POST: what a body parser already read, or the
 * stream, read no further than one byte past the cap.
 */
export declare function readBody(request: IncomingMessage & {
    body?: unknown;
}): Promise<string>;
