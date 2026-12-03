/**
 * Addresses without node:net, so the same code runs in Node, Bun, Deno and
 * edge runtimes. An address is read as its bits (a bigint), its family
 * beside it.
 */
type Parsed = {
    family: 4 | 6;
    bits: bigint;
};
export declare function parseIp(address: string): Parsed | null;
export declare function isIp(address: string): boolean;
export declare function inRange(address: string, cidr: string): boolean;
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
export declare function visitorIp(relay: string | undefined, connecting: string | null | undefined): string | undefined;
/**
 * An IPv4 address as Node's dual-stack sockets give it (::ffff:203.0.113.7)
 * is the IPv4 address: placed, hashed and matched as one.
 */
export declare function unmapped(address: string): string;
/** The first address of X-Forwarded-For: the client, as the proxies saw it. */
export declare function forwardedFor(header: string | null | undefined): string | undefined;
export {};
