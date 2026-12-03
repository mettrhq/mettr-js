# CLAUDE.md

mettr's JavaScript packages (mettr is always lower case; npm refused the
bare name `mettr`, so every package goes under the `@mettr` organization),
an npm workspaces monorepo since 2026-12-03 (decided with the user, after
Sentry's `@sentry/node` and `@sentry/nextjs`). Part of the mettr project
folder (`~/Projects/mettr`): the app is `../www` (read its CLAUDE.md and
`docs/spec.md`, section 6, for what an SDK does), the Laravel SDK
`../laravel` (the reference for server SDKs), the PHP client `../php`.

- `packages/browser`, `@mettr/browser`: a thin loader for mettr's browser
  script. The app serves the script at `/script.js` and owns the tracker
  (`resources/js/tracker`); this package only adds the script tag with
  `data-key` (and `data-api`) and the `window.mettr` queue the script
  replays. It never copies the tracker: a change to how the script reads
  its tag or its queue must be matched here.
- `packages/node`, `@mettr/node`: the server client on `fetch` (Node 20+,
  Bun, Deno, Workers, edge), no dependencies; Express, Fastify and Hono
  adapters as subpath exports (`./express`, `./fastify`, `./hono`) with
  the framework as an optional peer; `withMettr` for fetch handlers. What
  it sends on its own is the Laravel SDK's: crawls, 404s, exceptions (the
  class only, none with a status under 500), a sample of response times,
  the first-party proxy (`/_live/script.js`, `/_live/events`), the
  visitor's address behind Cloudflare.
- `packages/next`, `@mettr/next`: on `@mettr/node` and `@mettr/browser`.
  `<Mettr />`, `withMettr` for middleware.ts / proxy.ts (Next 16), server
  helpers through `after()`, `reportNotFound`, `onRequestError`. Middleware
  cannot see a page's status: crawls are sent with its own answer or 200.
- `packages/cloudflare`, `@mettr/cloudflare`: a Worker on `@mettr/node`
  placed on a site's routes, passing each request to the origin (so a
  crawl carries the origin's real status), the proxy, the tag added to
  HTML pages through `HTMLRewriter` (`METTR_INJECT=false` to skip), assets
  (by extension) sending nothing unless `assets: true`. Settings are
  Worker variables; the visitor's address is `CF-Connecting-IP`.
- `sdk-contract.json` is a copy of the app's `resources/sdk-contract.json`;
  `packages/node/src/contract.test.ts` holds the code to it. Copy it again
  when the app's changes.
- Public, MIT. Repo `mettrhq/mettr-js`.
- Published by `.github/workflows/publish.yml` on a tag `<package>-v<version>`
  (`browser-v0.1.2`, `node-v0.1.0`, `next-v0.1.0`, `cloudflare-v0.1.0`): npm Trusted Publishing
  (OIDC, provenance, no token; "npm stage publish", `npm@12 stage
  publish`), approved by the user with 2FA on npmjs.com. A new package's
  first version is published by the user by hand, then its Trusted
  Publisher is set. Never publish.
- Gates: `npm run typecheck`, `npm test` (100% coverage, each package),
  `npm run build`, `npm audit`.

## Working with the user

Same rules as the app: reply in Russian; code, docs and commits in English;
never `git push` or publish; commit on `main` after each logical block,
Conventional Commits, no Claude attribution; Edit tool for edits.
