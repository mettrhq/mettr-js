import { PROXY } from './contract.js';
import { visitorIp } from './ip.js';
/** The visitor as a Node request shows them. */
export function visitorFromNode(request, relay, userId, staff) {
    const header = (name) => {
        const value = request.headers[name];
        return Array.isArray(value) ? value[0] : value;
    };
    const encrypted = request.socket?.encrypted === true;
    const proto = header('x-forwarded-proto')?.split(',')[0]?.trim() ?? (encrypted ? 'https' : 'http');
    const host = header('x-forwarded-host') ?? header('host') ?? 'localhost';
    const ip = visitorIp(relay ?? request.socket?.remoteAddress, header('cf-connecting-ip'));
    const userAgent = header('user-agent');
    return {
        url: `${proto}://${host}${request.originalUrl ?? request.url ?? '/'}`,
        ...(ip === undefined ? {} : { ip }),
        ...(userAgent === undefined ? {} : { userAgent }),
        ...(userId === undefined ? {} : { userId }),
        ...(staff === undefined ? {} : { staff }),
    };
}
/**
 * The raw body of the proxy's POST: what a body parser already read, or the
 * stream, read no further than one byte past the cap.
 */
export async function readBody(request) {
    if (typeof request.body === 'string') {
        return request.body;
    }
    if (request.body instanceof Uint8Array) {
        return new TextDecoder().decode(request.body);
    }
    if (typeof request.body === 'object' && request.body !== null) {
        return JSON.stringify(request.body);
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
        const bytes = typeof chunk === 'string' ? new TextEncoder().encode(chunk) : chunk;
        chunks.push(bytes);
        size += bytes.length;
        if (size > PROXY.maxBytes) {
            break;
        }
    }
    return Buffer.concat(chunks).toString('utf8');
}
