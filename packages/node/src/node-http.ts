import type { IncomingMessage } from 'node:http';
import { PROXY } from './contract.js';
import { visitorIp } from './ip.js';
import { visitorPlace } from './place.js';
import type { Visitor } from './types.js';

/** The visitor as a Node request shows them. */
export function visitorFromNode(
    request: IncomingMessage & { originalUrl?: string },
    relay: string | undefined,
    userId: string | undefined,
    staff: boolean | undefined,
): Visitor {
    const header = (name: string): string | undefined => {
        const value = request.headers[name];

        return Array.isArray(value) ? value[0] : value;
    };
    const encrypted = (request.socket as { encrypted?: boolean } | undefined)?.encrypted === true;
    const proto = header('x-forwarded-proto')?.split(',')[0]?.trim() ?? (encrypted ? 'https' : 'http');
    const host = header('x-forwarded-host') ?? header('host') ?? 'localhost';
    const from = relay ?? request.socket?.remoteAddress;
    const ip = visitorIp(from, header('cf-connecting-ip'));
    const place = visitorPlace(from, header);
    const userAgent = header('user-agent');
    const referrer = header('referer');

    return {
        url: `${proto}://${host}${request.originalUrl ?? request.url ?? '/'}`,
        ...(ip === undefined ? {} : { ip }),
        ...(place === undefined ? {} : { place }),
        ...(userAgent === undefined ? {} : { userAgent }),
        ...(referrer === undefined ? {} : { referrer }),
        ...(userId === undefined ? {} : { userId }),
        ...(staff === undefined ? {} : { staff }),
    };
}

/**
 * The raw body of the proxy's POST: what a body parser already read, or the
 * stream, read no further than one byte past the cap.
 */
export async function readBody(request: IncomingMessage & { body?: unknown }): Promise<string> {
    if (typeof request.body === 'string') {
        return request.body;
    }

    if (request.body instanceof Uint8Array) {
        return new TextDecoder().decode(request.body);
    }

    if (typeof request.body === 'object' && request.body !== null) {
        return JSON.stringify(request.body);
    }

    const chunks: Uint8Array[] = [];
    let size = 0;

    for await (const chunk of request as AsyncIterable<Uint8Array | string>) {
        const bytes = typeof chunk === 'string' ? new TextEncoder().encode(chunk) : chunk;
        chunks.push(bytes);
        size += bytes.length;

        if (size > PROXY.maxBytes) {
            break;
        }
    }

    return Buffer.concat(chunks).toString('utf8');
}
