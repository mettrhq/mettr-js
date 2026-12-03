import { type ReactElement } from 'react';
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
export declare function Mettr({ publicKey }?: MettrProps): ReactElement | null;
export { getMettr, resetMettr, URL_HEADER } from './shared.js';
