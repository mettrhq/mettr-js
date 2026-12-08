# @mettr/next

Live analytics for Next.js: who is on your site right now, what they do,
where they came from and what broke, with no delay, in
[mettr](https://mettr.app). Page views come from mettr's browser script,
served from your own domain; crawlers' visits (search engines and AI
crawlers seldom run scripts), 404s and errors from the server.

```bash
npm install @mettr/next
```

Next.js 15.1 or later. Set `METTR_SECRET_KEY` and `METTR_PUBLIC_KEY` (the
site's settings in mettr, Tracking). Nothing is sent outside production
unless `METTR_ENABLED=true`.

## 1. The script

```tsx
// app/layout.tsx
import { Mettr } from '@mettr/next';

export default function RootLayout({ children }) {
    return (
        <html lang="en">
            <head>
                <Mettr />
            </head>
            <body>{children}</body>
        </html>
    );
}
```

## 2. The middleware

```ts
// proxy.ts (Next 16), or middleware.ts (Next 15) with `export const middleware`
import { withMettr } from '@mettr/next/middleware';

export const proxy = withMettr();

export const config = {
    matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
```

It serves the script and its events at `/_live/script.js` and
`/_live/events`, so ad blockers mostly let them through, and sends each
crawler's visit. Your own middleware goes inside:
`withMettr(async (request) => { ... })`. Pass `user` to tie events to the
signed-in person: `withMettr(undefined, { user: (request) => ... })`.

Middleware runs before the page, so a crawler's visit carries the status
your middleware answered (a redirect), or 200: Next gives middleware no
way to see the page's own.

## 3. 404s and errors

```tsx
// app/not-found.tsx
import { reportNotFound } from '@mettr/next/server';

export default async function NotFound() {
    await reportNotFound();

    return <h1>Not found</h1>;
}
```

```ts
// instrumentation.ts
export { onRequestError } from '@mettr/next/server';
```

Errors go by their class only, never their message, each with the page the
visitor came from (the `Referer` header), so mettr tells a broken link on
your own site from a scanner's guess; mettr strips it of tokens and
signatures before keeping it.

## Your own events

On the server (server actions, route handlers), sent after the response:

```ts
import { track, trackRevenue } from '@mettr/next/server';

await track('signup', { plan: 'pro' }, { userId: user.id });
await trackRevenue('order', 49.5, 'EUR');
```

In the browser:

```tsx
'use client';
import { track } from '@mettr/next/client';

track('export', { format: 'csv' });
```

`set` from the same import adds props to every page view and event from
then on (`set({ home_variant: 'b' })`, or a function asked at each send):
see `@mettr/browser`.

Props are flat: up to 30, each a string, number, boolean or null. For
anything else (subscriptions of your own billing, history, deploys),
`getMettr()` gives the `@mettr/node` client.

## Your MCP server

If your app answers MCP in a route handler (`app/mcp/route.ts`, Vercel's
`mcp-handler`), wrap it outside its auth, so a 401 that sends a client to
sign in counts too:

```ts
import { withMcp } from '@mettr/next/server';

const handler = createMcpHandler(/* your tools */);

export const GET = withMcp(handler);
export const POST = withMcp(handler, { userId: (request) => userFromToken(request) });
```

Each handshake, tool call, resource read and prompt becomes an `mcp.*`
event with the client (Claude, ChatGPT, Cursor...), how it ended and how
long it took, sent after the response through `after()`. Only the
tool's, resource's or prompt's name is sent, never the arguments or the
result, and nothing of the assistant's address or user agent; a failed
call's message only with `errors: true`. The middleware sends no crawl
for an MCP client's request. Read with Pro: see
[MCP analytics](https://mettr.app/docs/mcp-analytics).

## License

MIT
