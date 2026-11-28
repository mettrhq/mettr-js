# @mettr/browser

Live analytics for websites and SaaS products: who is on your site right
now, what they do, where they came from and what broke, with no delay.
This package adds [mettr](https://mettr.app)'s browser script to a page and
sends the product's own events.

```bash
npm install @mettr/browser
```

## Use

Load the script once, as early as you can, with the site's public key
(mettr, the site's settings):

```js
import { load, track } from '@mettr/browser';

load('pk_your_site_key');
```

Page views, navigation in single-page apps, outbound clicks and who is on
the page right now are then sent on their own. Send the product's own
events with `track`:

```js
track('signup', { plan: 'pro' });
```

Props are flat: up to 30, each a string, number, boolean or null. Calls made
before the script has loaded are kept and sent once it has.

The package is safe to import during server rendering (Next.js, Nuxt,
SvelteKit, Remix): without a window it does nothing.

## Through your own domain

To load the script and send events through a route on your own domain (ad
blockers mostly leave first-party requests alone):

```js
load('pk_your_site_key', {
    src: 'https://example.com/_live/script.js',
    api: 'https://example.com/_live/events',
});
```

## Content Security Policy

Allow the script and its requests: `script-src https://mettr.app` and
`connect-src https://mettr.app`, or your own domain when you proxy.

## Leaving yourself out

Run `localStorage.mettr_ignore = "true"` in the browser's console: that
browser sends nothing from then on.

## License

MIT
