# CLAUDE.md

The npm package `@mettr/browser` (mettr is always lower case; npm refused
the bare name `mettr` as too close to metro, mitt and mqtt, so every
package goes under the `@mettr` organization): a thin loader for mettr's
browser script. Part of the mettr project folder (`~/Projects/mettr`):
the app is `../www` (read its CLAUDE.md and `docs/spec.md`), which serves
the script at `/script.js` and owns the tracker
(`resources/js/tracker`); this package only adds the script tag with
`data-key` (and `data-api`) and the `window.mettr` queue the script replays.
It never copies the tracker: a change to how the script reads its tag or
its queue must be matched here.

- Public, MIT. Repo to be `mettrhq/js` (public).
- Published by `.github/workflows/publish.yml` on a `v*` tag through npm
  Trusted Publishing (OIDC, provenance, no token). The very first version
  is published by hand (`npm publish --access public` with 2FA), since a
  trusted publisher is set on an existing package.
- Gates: `npm run typecheck`, `npm test` (100% coverage), `npm run build`.

## Working with the user

Same rules as the app: reply in Russian; code, docs and commits in English;
never `git push` or publish; commit on `main` after each logical block,
Conventional Commits, no Claude attribution; Edit tool for edits.
