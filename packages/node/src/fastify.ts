import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Mettr } from './client.js';
import { PROXY } from './contract.js';
import { visitorFromNode } from './node-http.js';

export type FastifyOptions = {
    /** The signed-in user's id, read as the response finishes. */
    user?: (request: FastifyRequest) => string | undefined;
    /** Whether the request is staff's: nothing of theirs is sent. */
    staff?: (request: FastifyRequest) => boolean;
};

function visitor(request: FastifyRequest, options: FastifyOptions) {
    // request.ip honours Fastify's trustProxy.
    return visitorFromNode(request.raw, request.ip, options.user?.(request), options.staff?.(request));
}

/**
 * A Fastify plugin: the first-party proxy as two routes, and hooks for
 * crawls, 404s, exceptions and a sample of response times. It applies to
 * the whole app (it skips Fastify's encapsulation, as fastify-plugin does):
 * app.register(mettrFastify(mettr)).
 */
export function mettrFastify(mettr: Mettr, options: FastifyOptions = {}) {
    async function plugin(fastify: FastifyInstance): Promise<void> {
        if (mettr.proxyPath !== null) {
            fastify.get(`/${mettr.proxyPath}/script.js`, async (_request, reply) => {
                const script = await mettr.proxyScript();

                return reply.code(script.status).headers(script.headers).send(script.body);
            });

            fastify.post(`/${mettr.proxyPath}/events`, { bodyLimit: PROXY.maxBytes }, async (request, reply) => {
                const raw = typeof request.body === 'string' ? request.body : JSON.stringify(request.body ?? null);
                const result = mettr.proxyEvents(raw, visitor(request, options));

                return reply.code(result.status).send(result.body);
            });
        }

        fastify.addHook('onResponse', async (request, reply) => {
            mettr.finished({
                status: reply.statusCode,
                ms: reply.elapsedTime,
                route: request.routeOptions.url,
                visitor: visitor(request, options),
            });
        });

        fastify.addHook('onError', async (request, _reply, error) => {
            mettr.exception(error, visitor(request, options));
        });
    }

    Object.defineProperty(plugin, Symbol.for('skip-override'), { value: true });

    return plugin;
}
