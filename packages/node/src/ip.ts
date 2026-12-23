import { CLOUDFLARE } from './contract.js';

/**
 * Addresses without node:net, so the same code runs in Node, Bun, Deno and
 * edge runtimes. An address is read as its bits (a bigint), its family
 * beside it.
 */

type Parsed = { family: 4 | 6; bits: bigint };

function parseV4(address: string): bigint | null {
    const parts = address.split('.');

    if (parts.length !== 4) {
        return null;
    }

    let bits = 0n;

    for (const part of parts) {
        if (!/^\d{1,3}$/.test(part) || Number(part) > 255) {
            return null;
        }

        bits = (bits << 8n) | BigInt(part);
    }

    return bits;
}

function parseV6(address: string): bigint | null {
    // A zone (fe80::1%en0) names the interface, not the address.
    const bare = address.split('%')[0]!;
    const halves = bare.split('::');

    if (halves.length > 2) {
        return null;
    }

    const groups = (half: string | undefined): string[] | null => {
        if (half === undefined || half === '') {
            return [];
        }

        const list = half.split(':');
        const last = list[list.length - 1]!;

        // An IPv4 tail (::ffff:203.0.113.7) is two groups.
        if (last.includes('.')) {
            const v4 = parseV4(last);

            if (v4 === null) {
                return null;
            }

            list.splice(list.length - 1, 1, (v4 >> 16n).toString(16), (v4 & 0xffffn).toString(16));
        }

        return list.every((group) => /^[0-9a-f]{1,4}$/i.test(group)) ? list : null;
    };

    const head = groups(halves[0]);
    const tail = groups(halves[1]);

    if (head === null || tail === null) {
        return null;
    }

    const missing = 8 - head.length - tail.length;

    if (halves.length === 1 ? missing !== 0 : missing < 1) {
        return null;
    }

    let bits = 0n;

    for (const group of [...head, ...Array<string>(halves.length === 1 ? 0 : missing).fill('0'), ...tail]) {
        bits = (bits << 16n) | BigInt(`0x${group}`);
    }

    return bits;
}

export function parseIp(address: string): Parsed | null {
    const trimmed = address.trim();

    if (trimmed.includes(':')) {
        const bits = parseV6(trimmed);

        return bits === null ? null : { family: 6, bits };
    }

    const bits = parseV4(trimmed);

    return bits === null ? null : { family: 4, bits };
}

export function isIp(address: string): boolean {
    return parseIp(address) !== null;
}

export function inRange(address: string, cidr: string): boolean {
    const [base, prefix] = cidr.split('/') as [string, string | undefined];
    const ip = parseIp(address);
    const network = parseIp(base);

    if (ip === null || network === null || ip.family !== network.family) {
        return false;
    }

    const width = ip.family === 4 ? 32n : 128n;
    const shift = width - BigInt(prefix ?? width);

    return ip.bits >> shift === network.bits >> shift;
}

/** Whether Cloudflare relayed the request, so its headers can be believed. */
export function viaCloudflare(relay: string | undefined): boolean {
    const from = relay === undefined ? undefined : unmapped(relay);

    return from !== undefined && CLOUDFLARE.some((range) => inRange(from, range));
}

/**
 * Whether Cloudflare's word on the visitor's place counts: it relayed the
 * request, or the relay is the visitor's address already (Express's "trust
 * proxy", X-Forwarded-For's first), so that the two agree. Sent past
 * Cloudflare, such a request could misplace only its own sender.
 */
export function placedByCloudflare(relay: string | undefined, connecting: string | null | undefined): boolean {
    const from = parseIp(unmapped(relay ?? ''));
    const visitor = parseIp(unmapped(connecting ?? ''));

    return viaCloudflare(relay) || (from !== null && from.family === visitor?.family && from.bits === visitor.bits);
}

/**
 * The visitor's address, not the edge node relaying the request.
 *
 * Behind Cloudflare, the address the request came from (the relay) is a
 * Cloudflare node: every visitor would be placed where the node is, and
 * would become a new visitor whenever Cloudflare routed them through
 * another. CF-Connecting-IP names the address Cloudflare took the request
 * from, and counts only when the request came from Cloudflare: one sent to
 * the server directly could name any address.
 */
export function visitorIp(relay: string | undefined, connecting: string | null | undefined): string | undefined {
    const from = relay === undefined ? undefined : unmapped(relay);

    if (typeof connecting === 'string' && isIp(connecting) && viaCloudflare(relay)) {
        return unmapped(connecting);
    }

    return from;
}

/**
 * An IPv4 address as Node's dual-stack sockets give it (::ffff:203.0.113.7)
 * is the IPv4 address: placed, hashed and matched as one.
 */
export function unmapped(address: string): string {
    const trimmed = address.trim();
    const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(trimmed);

    return mapped === null ? trimmed : mapped[1]!;
}

/** The first address of X-Forwarded-For: the client, as the proxies saw it. */
export function forwardedFor(header: string | null | undefined): string | undefined {
    const first = header?.split(',')[0]?.trim();

    return first !== undefined && first !== '' && isIp(first) ? first : undefined;
}
