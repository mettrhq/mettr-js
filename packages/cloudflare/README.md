# @mettr/cloudflare

Live analytics for any site behind Cloudflare, with no change to the site:
a Worker on the site's routes passes each request to the origin as it was
and sends [mettr](https://mettr.app) what only a server sees. Crawlers'
visits (search engines and AI crawlers seldom run scripts) go with the
status the origin answered, alongside people's 404s (each with the page
the visitor came from, so a broken link on the site stands apart from a
scanner's guess), 5xx answers (`server_error`, an origin that is down
included) and a sample of response times, each with how Cloudflare's cache
answered (`cache`) and from which data center (`colo`). Each event says
where Cloudflare places the visitor (country, region, city), with nothing
to turn on.
The Worker also serves mettr's browser script from the site's own domain
and adds its tag to every HTML page.

For a static site, a site builder behind Cloudflare, or a CMS you would
rather not touch.

## Set up

```bash
npm create cloudflare@latest mettr-worker -- --type hello-world --ts
cd mettr-worker
npm install @mettr/cloudflare
```

```ts
// src/index.ts
export { default } from '@mettr/cloudflare';
```

```jsonc
// wrangler.jsonc: run on every path of the site
{
    "routes": [{ "pattern": "example.com/*", "zone_name": "example.com" }]
}
```

```bash
npx wrangler secret put METTR_SECRET_KEY
npx wrangler secret put METTR_PUBLIC_KEY
npx wrangler deploy
```

The keys are in mettr, the site's settings, Tracking.

## Settings

| variable | what |
|---|---|
| `METTR_SECRET_KEY` | the site's secret key, as a Worker secret |
| `METTR_PUBLIC_KEY` | the site's public key, for the tag the Worker adds |
| `METTR_INJECT` | `false` when the pages carry mettr's tag already |
| `METTR_IGNORE` | paths that send nothing, comma separated (`/up` by default; `*` matches anything) |
| `METTR_PROXY_PATH` | the first-party path, `_live` by default |

## Your own Worker

```ts
import { mettrWorker } from '@mettr/cloudflare';

export default {
    fetch: mettrWorker({
        user: (request) => readUserIdFromCookie(request),
        staff: (request) => request.headers.has('x-staff'),
        assets: false,    // images, scripts and fonts send nothing (the default)
    }),
};
```

The visitor's address is Cloudflare's `CF-Connecting-IP`; mettr places
the visitor and drops the address. Only what a browser may send passes
through `/_live/events`.

An MCP client's request (one that names the MCP protocol or a session,
or asks for an event stream) passes through as it is, sending nothing:
an assistant's user agent would read as a crawler's. To count the calls
to an MCP server, use the SDK of the app behind the Worker, or in a
Worker of your own that answers MCP, `withMcp` from `@mettr/node/mcp`.

## License

MIT
