# Contributing to fumes

Thanks for helping. fumes is small on purpose. Most contributions fit in an afternoon: a new provider, a corrected limit, a parser fix for a real API response, or a clearer message.

## Ground rules

- **Never guess a limit.** Every free-tier number in `src/limits/*.json` links to the provider's own pricing or limits page and carries the date it was checked. If you can't find it there, leave it out and fumes shows the meter as having no known limit.
- **Never show a failure as 0%.** A provider that errors is "not checked", with the reason.
- **Tokens never leave the machine and never appear in output.** That includes `--json`, `doctor`, error messages and test snapshots.
- **No runtime dependencies.** Node 20+ has `fetch`, `parseArgs` and a test runner built in.
- **Test against real response shapes.** Fixtures should match what the provider actually returns, ideally captured from a real account with names and IDs replaced.

## Set up

You need Node 20 or newer.

```sh
git clone https://github.com/SujalXplores/fumes
cd fumes
npm install        # also builds
npm test           # build + node --test
npm run lint       # tsc --noEmit
FUMES_DEMO=1 node dist/src/bin.js
```

## Where things live

| Path | What it does |
|---|---|
| `src/cli.ts`, `src/run.ts` | Commands, flags, exit codes. |
| `src/providers/` | One file per provider behind the `Provider` interface. Each takes an injected `fetch`, so tests run on fixtures. |
| `src/limits/*.json` | Free-tier limits, each with `source` and `checked`. |
| `src/meters.ts`, `src/project.ts` | Matching usage to limits, and the "full in ~N days" projection. |
| `src/render.ts` | The table and bars. |
| `test/fixtures/` | Recorded API responses. |
| `docs/providers.md` | What each API does and doesn't expose. Update it when you learn something new. |

## Correcting or adding a limit

1. Find the number on the provider's own docs or pricing page.
2. Edit the entry in `src/limits/<provider>.json`: the value, the unit, `source` (the exact page) and `checked` (today's date).
3. Run `npm test`. If a test pins the old value, update it.
4. Use the "Limit correction" issue form if you'd rather report it than fix it.

## Adding a provider

1. Create `src/providers/<name>.ts` implementing the interface in `provider.ts`. `cloudflare.ts` is the shortest complete example.
2. Read tokens through `src/config.ts` from a `FUMES_<NAME>_TOKEN` environment variable.
3. Add the provider's verified limits to `src/limits/<name>.json`.
4. Add fixtures and a `<name>.test.ts` covering parsing, a failed request, and an unknown meter.
5. Add a section to `docs/providers.md` and a row to the README's "What it covers" table.

## Pull requests

- One change per PR. Small PRs get reviewed quickly.
- Run `npm run lint && npm test` before pushing. CI runs the same on Linux and macOS.
- Commit messages in the imperative ("Add Netlify provider", "Fix R2 unit conversion"), with a body that says why.
- Add a line under "Unreleased" in `CHANGELOG.md` for anything users will notice.

## Credit

Every merged pull request puts you on the contributors wall in the README, and your change is credited by name in the changelog and release notes.

## Releasing (maintainers)

1. Bump `version` in `package.json` and move the "Unreleased" notes in `CHANGELOG.md` under it.
2. Publish a GitHub release with a matching tag (`v0.2.0`). Click "Generate release notes" too, so new contributors are thanked.
3. The release workflow tests the tag and publishes it to npm with provenance.
