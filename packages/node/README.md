# @mettr/node

Live analytics for websites and SaaS products: who is on your site right
now, what they do, where they came from and what broke, with no delay.
This package sends a server's side of it to [mettr](https://mettr.app):
your product's own events, crawlers' visits (search engines and AI
crawlers seldom run the browser script), 404s, exceptions, response times
and subscriptions, and serves the browser script from your own domain.

```bash
npm install @mettr/node
```

It runs wherever `fetch` does: Node 20+, Bun, Deno, Cloudflare Workers,
Vercel's edge. For Next.js, `@mettr/next` does it all in a few lines.

## Settings

The client reads the environment; options passed to it win.

| variable | what |
|---|---|
| `METTR_SECRET_KEY` | the site's secret key (mettr, the site's settings, Tracking); keep it on the server |
| `METTR_PUBLIC_KEY` | the site's public key, for the script tag and the proxy |
| `METTR_ENABLED` | `true` or `false`; by default on only when `NODE_ENV` is `production` |
| `METTR_PROXY_PATH` | the first-party path, `_live` by default; empty serves the script from mettr |
| `METTR_ENDPOINT` | where mettr runs, `https://mettr.app` |

```js
import { Mettr } from '@mettr/node';

export const mettr = new Mettr();
```

## Express

```js
import { mettrErrorHandler, mettrMiddleware } from '@mettr/node/express';

app.use(session(...));                  // first, so events carry the user
app.use(mettrMiddleware(mettr, {
    user: (req) => req.user?.id?.toString(),
    staff: (req) => req.user?.isAdmin === true,
}));

// ...your routes

app.use(mettrErrorHandler(mettr));      // after the routes
```

Behind Cloudflare, visitors are placed where it says they are: the country,
and the city once the zone adds visitor location headers. With a Worker in
front of the app that hands the place on (`withPlace` of
`@mettr/cloudflare`), set `METTR_WORKER=true`.

Set Express's `trust proxy` when the app runs behind a proxy, so `req.ip`
is the visitor's. Behind Cloudflare the visitor's address comes from
`CF-Connecting-IP`, and only when the request came from Cloudflare.

## Fastify

```js
import { mettrFastify } from '@mettr/node/fastify';

await app.register(mettrFastify(mettr, { user: (request) => request.user?.id }));
```

## Hono

```js
import { mettrHono } from '@mettr/node/hono';

app.use(mettrHono(mettr, { user: (c) => c.get('user')?.id }));
```

On Cloudflare Workers the batch is sent through `waitUntil`, after the
response. On Node or Bun, pass the socket's address:
`relay: (c) => getConnInfo(c).remote.address`.

## Bun, Deno, Workers

```js
import { Mettr, withMettr } from '@mettr/node';

const mettr = new Mettr({ flushInterval: 0 });

export default {
    fetch: withMettr(mettr, (request, env, ctx) => app.fetch(request, env, ctx)),
};
```

## In the page

```js
res.send(`<head>${mettr.scriptTag()}</head>`);
```

The tag loads the script from `/_live/script.js` and sends its events to
`/_live/events`, which the middleware serves: ad blockers mostly leave
first-party requests alone, and the events carry the visitor's address and
user as your server saw them. Only what a browser may send passes (page
views, events, JavaScript errors, engagement, Web Vitals, presence), never a
time, a user, an address or revenue.

A page that loads the script from mettr itself (no proxy) can name the person
signed in with their id's signature, which mettr checks against your secret
key: pass it to `@mettr/browser`'s `load` or `identify`, or render
`data-user` and `data-user-sig` on the tag.

```js
const signature = await mettr.userSignature(String(user.id));
```

## Your own events

```js
mettr.event('signup', { plan: 'pro' }, { userId: '42' });
mettr.revenue('order', 49.5, 'EUR', { items: 2 });
mettr.error('PaymentFailed', { provider: 'stripe' });
```

Props are flat: up to 30, each a string, number, boolean or null. Events
wait a second to go together (`flushInterval`); a serverless function
awaits `mettr.flush()` before it ends.

## Subscriptions

For MRR when your billing is your own (anything but Stripe, Paddle or
Polar, which mettr reads itself), send each subscription whenever it
changes, and every one once for the history:

```js
mettr.subscription({
    id: 'sub_1',
    status: 'active',           // active, past_due, trialing, paused, canceled
    amount: 19,                 // each cycle, before tax, in the main unit
    currency: 'USD',
    interval: 'month',          // day, week, month, year
    userId: '42',
    plan: 'Pro',
});
```

## Your MCP server

If you run an MCP server with `@modelcontextprotocol/sdk`, wrap its
transport (Streamable HTTP, SSE or stdio) before connecting it:

```js
import { trackMcp } from '@mettr/node/mcp';

const transport = trackMcp(mettr, new StreamableHTTPServerTransport({ sessionIdGenerator: () => crypto.randomUUID() }), {
    userId: (extra) => extra?.authInfo?.extra?.userId,   // who signed in, from your auth
});
await server.connect(transport);
```

Each call an AI assistant makes is sent as an event: `mcp.connect` (the
handshake), `mcp.tool`, `mcp.resource` and `mcp.prompt`, with the tool's,
resource's or prompt's name, the client (Claude, ChatGPT, Cursor…), its
version, the protocol, how the call ended (`ok`, `tool_error`, `error`),
the JSON-RPC error code and the time it took. Lists and pings are not
sent. The MCP panels read them with mettr's Pro plan.

The arguments and what came back are never sent; a failed call's message
only with `errors: true` (its first 200 characters), as it may quote what
the user's assistant sent. The client's address and user agent are not
sent: they are the assistant's servers', so mettr counts the person by
`userId` (or a hash of the session). A request your auth refuses before
the transport sees it (the 401 that starts sign-in) is not counted here:
for that, wrap the fetch handler instead.

An MCP server behind a fetch handler (Hono, a Worker, `mcp-handler`, Bun
or Deno) is wrapped whole, outside its auth, so a refusal at the door
(`sign_in` for a 401, `forbidden`, `throttled`, `failed`) is counted too:

```js
import { withMcp } from '@mettr/node/mcp';

const handler = withMcp(mettr, mcpHandler, {
    userId: (request) => userFromToken(request),   // may be async
});
app.all('/mcp', (c) => handler(c.req.raw));       // Hono; a Worker passes (request, env, ctx)
```

A streamed answer is counted when its stream ends; a Worker's
`ctx.waitUntil` keeps it alive until then (or pass `waitUntil`). The
middleware of this package sends no crawl, 404 or timing for an MCP
client's request (`isMcpRequest`) or for the path a transport answers on.

## History and deploys

```js
await mettr.import(rows);       // each with ts and source_id: a second run adds nothing
await mettr.annotation('Deployed v2.4', { url: 'https://github.com/acme/app/releases/v2.4' });
```

## What is sent on its own

- A crawler's request: its page and status, as a crawl (mettr names the
  crawler and checks it against its owner's network).
- A person's 404, as an error.
- An exception, by its class only, never its message; a client's error
  (a status under 500) is not one.
- With each error, the page the visitor came from (the `Referer` header),
  so mettr tells a broken link on your own site from a scanner's guess;
  mettr strips it of tokens and signatures before keeping it.
- One request in twenty's response time, by route.
- Nothing for `/up` (`ignore`), for staff, or while mettr is off.

Sending never throws into your app: a failed batch answers `false` and is
told to `onError`, without its events.

## License

MIT
