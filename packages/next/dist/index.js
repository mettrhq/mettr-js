import { Mettr as Client } from '@mettr/node';
import { createElement } from 'react';
import { getMettr } from './shared.js';
/**
 * The script tag, for the root layout's <head> or <body>: through the
 * first-party path the middleware serves, with the site's public key.
 * Renders nothing while mettr is off (outside production by default).
 */
export function Mettr({ publicKey } = {}) {
    const shared = getMettr();
    const mettr = publicKey === undefined
        ? shared
        : new Client({ publicKey, enabled: shared.enabled, endpoint: shared.endpoint, proxyPath: shared.proxyPath });
    const attributes = mettr.scriptAttributes();
    return attributes === null ? null : createElement('script', { defer: true, ...attributes });
}
export { getMettr, resetMettr, URL_HEADER } from './shared.js';
