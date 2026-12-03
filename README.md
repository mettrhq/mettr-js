# mettr for JavaScript

Live analytics for websites and SaaS products: who is on your site right
now, what they do, where they came from and what broke, with no delay.
[mettr](https://mettr.app)'s JavaScript packages:

| package | for |
|---|---|
| [`@mettr/browser`](packages/browser) | the browser script and the page's own events |
| [`@mettr/node`](packages/node) | servers: Node, Bun, Deno, Workers; Express, Fastify, Hono |
| [`@mettr/next`](packages/next) | Next.js: the script, a first-party proxy, crawlers, 404s, errors |
| [`@mettr/cloudflare`](packages/cloudflare) | a Worker in front of any site on Cloudflare, with no change to the site |

## Developing

```bash
npm install
npm run typecheck
npm test          # 100% coverage, each package
npm run build
```

`sdk-contract.json` is a copy of the app's `resources/sdk-contract.json`
(limits, the proxy's types and fields, crawlers, Cloudflare's ranges);
`@mettr/node`'s `contract.test.ts` holds the code to it.

## License

MIT
