import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Mettr } from './client.js';
export type FastifyOptions = {
    /** The signed-in user's id, read as the response finishes. */
    user?: (request: FastifyRequest) => string | undefined;
    /** Whether the request is staff's: nothing of theirs is sent. */
    staff?: (request: FastifyRequest) => boolean;
};
/**
 * A Fastify plugin: the first-party proxy as two routes, and hooks for
 * crawls, 404s, exceptions and a sample of response times. It applies to
 * the whole app (it skips Fastify's encapsulation, as fastify-plugin does):
 * app.register(mettrFastify(mettr)).
 */
export declare function mettrFastify(mettr: Mettr, options?: FastifyOptions): (fastify: FastifyInstance) => Promise<void>;
