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

- Public, MIT. Repo `mettrhq/mettr-js` (public; `mettrhq/js` until 2026-11-29).
- Published as in xmlvalid's clients: `.github/workflows/publish.yml` on a
  `v*` tag stages the version through npm Trusted Publishing (OIDC,
  provenance, no token; permission "npm stage publish", `npm@12 stage
  publish`), and the user approves it with 2FA on npmjs.com (Staged
  Packages). Never publish by hand.
- Gates: `npm run typecheck`, `npm test` (100% coverage), `npm run build`.

## Working with the user

Same rules as the app: reply in Russian; code, docs and commits in English;
never `git push` or publish; commit on `main` after each logical block,
Conventional Commits, no Claude attribution; Edit tool for edits.
