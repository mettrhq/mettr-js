/**
 * mettr for servers: live analytics for websites and SaaS products. The
 * client runs wherever fetch does (Node, Bun, Deno, Cloudflare Workers,
 * Vercel's edge); the framework middleware lives in @mettr/node/express,
 * @mettr/node/fastify and @mettr/node/hono.
 */

export { Mettr, VERSION } from './client.js';
export type { MettrOptions } from './client.js';
export * from './contract.js';
export { isMcpRequest, settle, visitorFromRequest, withMettr } from './fetch.js';
export type { Handler, VisitorOptions, WithMettrOptions } from './fetch.js';
export { forwardedFor, inRange, isIp, visitorIp } from './ip.js';
export { cloudflarePlace, visitorPlace, withPlace } from './place.js';
export type * from './types.js';
