/**
 * mettr for the browser, from npm: loads mettr's script and sends the
 * page's own events.
 *
 * The script itself (page views, SPA navigation, outbound clicks, presence)
 * is served by mettr and kept up to date there; this package only adds the
 * script tag and a queue, so calls made before the script has loaded are
 * sent once it has (global props first, so the first page view has them). Safe to import during server rendering: nothing runs
 * without a window.
 */

export type Props = Record<string, string | number | boolean | null>;

export type LoadOptions = {
    /** Where the script is loaded from: mettr itself, or a first-party proxy route. */
    src?: string;
    /** Where events go when not to the script's own origin. */
    api?: string;
};

/**
 * Props for every page view and event from then on: an object kept (null
 * takes a key away), or a function asked at each send.
 */
export type GlobalProps = Props | (() => Props);

type Call = ['event', string, (Props | undefined)?] | ['set', GlobalProps];

type Mettr = ((...call: Call) => void) & { q?: Call[] };

declare global {
    interface Window {
        mettr?: Mettr;
    }
}

export const DEFAULT_SRC = 'https://mettr.app/script.js';

const SCRIPT_ID = 'mettr-script';

/**
 * The real window.mettr once the script runs; until then a stub that keeps
 * the calls in window.mettr.q, which the script replays when it starts.
 */
function mettr(win: Window): Mettr {
    if (win.mettr === undefined) {
        const queue: Call[] = [];
        const stub: Mettr = (...call) => {
            queue.push(call);
        };
        stub.q = queue;
        win.mettr = stub;
    }

    return win.mettr;
}

/**
 * Adds mettr's script to the page with the site's public key (mettr, the
 * site's settings). Called once, early; later calls change nothing.
 */
export function load(key: string, options: LoadOptions = {}): void {
    if (typeof window === 'undefined') {
        return;
    }

    mettr(window);

    if (document.getElementById(SCRIPT_ID) !== null) {
        return;
    }

    const script = document.createElement('script');
    script.id = SCRIPT_ID;
    script.defer = true;
    script.src = options.src ?? DEFAULT_SRC;
    script.dataset.key = key;

    if (options.api !== undefined) {
        script.dataset.api = options.api;
    }

    document.head.appendChild(script);
}

/**
 * Sends one of the product's own events, with flat props: up to 30, each a
 * string, number, boolean or null.
 */
export function track(name: string, props?: Props): void {
    if (typeof window === 'undefined') {
        return;
    }

    mettr(window)('event', name, props);
}

/**
 * Adds props to every page view and event from then on, the first page
 * view included when called before the script has loaded: a test's
 * variant, say. An object is merged with those set before, null taking
 * a key away; a function is asked at each send, for a value that changes
 * without a reload. An event's own props win a key both have. Set a
 * visitor's own values here, in the browser: written into cached HTML,
 * they would be everyone's.
 */
export function set(props: GlobalProps): void {
    if (typeof window === 'undefined') {
        return;
    }

    mettr(window)('set', props);
}
