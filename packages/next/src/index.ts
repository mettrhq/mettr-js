import { Mettr as Client } from '@mettr/node';
import { createElement, type ReactElement } from 'react';
import { getMettr } from './shared.js';

/**
 * mettr for Next.js. <Mettr /> in the root layout adds the browser script;
 * the middleware (@mettr/next/middleware) serves it from your own domain
 * and sends crawlers' visits; @mettr/next/server sends the app's own
 * events, 404s and errors.
 */

export type MettrProps = {
    /** Another public key than METTR_PUBLIC_KEY. */
    publicKey?: string;
};

/**
 * The script tag, for the root layout's <head> or <body>: through the
 * first-party path the middleware serves, with the site's public key.
 * Renders nothing while mettr is off (outside production by default).
 */
export function Mettr({ publicKey }: MettrProps = {}): ReactElement | null {
    const shared = getMettr();
    const mettr =
        publicKey === undefined
            ? shared
            : new Client({ publicKey, enabled: shared.enabled, endpoint: shared.endpoint, proxyPath: shared.proxyPath });
    const attributes = mettr.scriptAttributes();

    return attributes === null ? null : createElement('script', { defer: true, ...attributes });
}

export { getMettr, resetMettr, URL_HEADER } from './shared.js';
