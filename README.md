<p align="center">
  <img src="assets/banner.svg" alt="fumes: see how much free tier your side projects have left, before it runs out" width="100%">
</p>

<p align="center">
  <a href="https://github.com/SujalXplores/fumes/actions/workflows/ci.yml"><img src="https://github.com/SujalXplores/fumes/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://www.npmjs.com/package/fumes"><img src="https://img.shields.io/npm/v/fumes?color=FFB547&label=npm" alt="npm version"></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A520-4ADE80" alt="Node 20 or newer">
  <img src="https://img.shields.io/badge/dependencies-0-4ADE80" alt="Zero runtime dependencies">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/SujalXplores/fumes?color=8D97AD" alt="MIT license"></a>
  <a href="https://github.com/SujalXplores/fumes/stargazers"><img src="https://img.shields.io/github/stars/SujalXplores/fumes?style=flat&color=FF6B5A&label=stars" alt="GitHub stars"></a>
</p>

<p align="center">
  <b>Your side projects run on free tiers. fumes tells you which one is about to run dry.</b><br>
  One table for Vercel, Cloudflare and Supabase: how much is used, how fast, and what's paused.
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#what-it-covers">What it covers</a> ·
  <a href="#works-with-your-agent-and-cron">Agents and cron</a> ·
  <a href="#faq">FAQ</a> ·
  <a href="#contributors">Contributors</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

<p align="center">
  <img src="assets/demo.svg" alt="Terminal demo: npx fumes shows free-tier usage per provider with bars and a pace column, then fumes watch exits 2 when a meter passes 80 percent" width="900">
</p>

<p align="center"><sub>Sample data from demo mode (<code>FUMES_DEMO=1</code>). Every name and number in it is made up.</sub></p>

## Why

Side projects live on free tiers. Each provider has its own dashboard, its own units and its own reset rules, so you usually find out you ran out when the site stops working. A free Supabase project that nobody touched for a week gets paused, and the warning goes to an email you might not read.

fumes puts all of it in one table in your terminal: how much of each free limit is used, how fast it is going, and which projects are paused or close to it.

## How it works

| Step | What happens |
| --- | --- |
| 1. Read | fumes calls each provider's own billing or management API with a token from your environment. |
| 2. Compare | It matches each usage line to the free-tier limit from the provider's pricing page. Every limit in `src/limits/` has its source URL and the date it was checked. |
| 3. Project | It takes the last 7 days of daily usage, works out the pace, and says whether the meter fills before it resets. |

Everything runs on your machine. Tokens are only sent to the provider they belong to, and are never printed or logged.

## Install

Needs Node.js 20 or newer. fumes has no runtime dependencies.

```sh
npm install -g fumes
# or run it once without installing
npx fumes --help
```

Straight from GitHub (builds on install):

```sh
npx github:SujalXplores/fumes --help
```

From source:

```sh
git clone https://github.com/SujalXplores/fumes && cd fumes
npm install
node dist/src/bin.js --help
```

## Quick start

Try it with sample data first:

```sh
FUMES_DEMO=1 fumes
```

Then add a token for each provider you use and check again:

```sh
export FUMES_VERCEL_TOKEN=...
fumes doctor                           # which providers are set up and reachable
fumes                                  # the table
```

| Provider | Environment variables | Token |
| --- | --- | --- |
| Vercel | `FUMES_VERCEL_TOKEN`, optional `FUMES_VERCEL_TEAM` (team ID or slug) | An access token for the team |
| Cloudflare | `FUMES_CLOUDFLARE_TOKEN`, `FUMES_CLOUDFLARE_ACCOUNT` | An API token with Billing Read, plus your 32-character account ID |
| Supabase | `FUMES_SUPABASE_TOKEN` | A personal access token. If it is scoped, API request counts need `analytics_usage_read` |

Providers without a token are skipped.

<details>
<summary><strong>All commands</strong></summary>

```
fumes [provider]            check every configured provider, or just one
fumes watch [provider]      single check for cron; exit 2 if a meter is past --warn
fumes doctor                show which providers are configured and reachable

--json          print JSON instead of a table
--since <Nd>    days of history used for the pace, default 7d
--sort used     order rows by percent used, highest first (table only)
--warn <pct>    warning threshold in percent, default 80
--no-color      plain output (NO_COLOR is respected too)
-h, --help      show help
-v, --version   show the version
```

</details>

## What it covers

| Provider | What fumes reads | Meters | Notes |
| --- | --- | --- | --- |
| Vercel | `GET /v1/billing/charges` (daily FOCUS rows) | Hobby limits: Fast Data Transfer, CDN Requests, Function Invocations, Active CPU, Image Transformations and more | Limits are per team. The project column names the biggest user of each meter. |
| Cloudflare | `GET /accounts/{id}/billable-usage` | Workers requests, KV, D1 (daily), R2 (monthly) | Daily limits reset at 00:00 UTC. Matching for free accounts is not yet confirmed with a real account. |
| Supabase | `GET /v1/projects`, organization plan, API request counts | Project status, 7-day API requests | The Management API has no usage meters, so this is status and activity only. |

The details, including what each API does not expose, are in [docs/providers.md](docs/providers.md).

What the pace column means:

| Text | Meaning |
| --- | --- |
| `full in ~6 days` | At the last 7 days' pace, the free limit runs out before the period resets. |
| `resets at period end` | At this pace it lasts until the monthly reset. |
| `resets 00:00 UTC` | A daily limit. The percentage is the latest reported day. |
| `fine` | No usage, or usage is going down. |
| `over the free limit` | Already past it. |
| `needs 2+ days of data` | Not enough history to work out a pace. |

## Safety

- Tokens come from environment variables only. fumes never writes them to disk, never prints them, and scrubs them from error messages, including in `--json`.
- fumes only reads. It never changes anything in your accounts.
- A provider that fails shows as `not checked: <reason>`, never as 0% used.
- If a limit could not be verified on the provider's own page, fumes shows the raw usage instead of guessing a percentage.

## Works with your agent and cron

`--json` prints everything the table shows, plus each meter's limit, unit, period end, pace per day and the source URL of the limit.

```sh
fumes --json | jq '.warnings'
```

Exit codes:

| Code | Meaning |
| --- | --- |
| 0 | Checked, nothing past the threshold |
| 1 | Bad arguments |
| 2 | `watch`: a meter is at or past `--warn`, or over its free limit |
| 3 | A configured provider could not be checked |

`fumes watch` prints nothing when everything is fine, so cron only emails you when something needs a look:

```cron
0 9 * * * FUMES_VERCEL_TOKEN=... fumes watch --warn 80
```

### Scheduled GitHub Actions workflow

To get an email from GitHub Actions when a meter crosses `--warn`, drop this into `.github/workflows/fumes-watch.yml` and add tokens for the providers you use under **Settings → Secrets and variables → Actions**.

Use **read-only** tokens (for example, Cloudflare Billing Read or a read-scoped token where supported). Any provider whose secret is unset is skipped.

```yaml
name: fumes watch

on:
  schedule:
    - cron: "0 9 * * *"
  workflow_dispatch:

jobs:
  watch:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/setup-node@v4
        with:
          node-version: "20"
      - name: Check free-tier usage
        env:
          FUMES_VERCEL_TOKEN: ${{ secrets.FUMES_VERCEL_TOKEN }}
          FUMES_VERCEL_TEAM: ${{ secrets.FUMES_VERCEL_TEAM }}
          FUMES_CLOUDFLARE_TOKEN: ${{ secrets.FUMES_CLOUDFLARE_TOKEN }}
          FUMES_CLOUDFLARE_ACCOUNT: ${{ secrets.FUMES_CLOUDFLARE_ACCOUNT }}
          FUMES_SUPABASE_TOKEN: ${{ secrets.FUMES_SUPABASE_TOKEN }}
        run: npx fumes watch --warn 80
```

## FAQ

<details>
<summary><strong>Does it predict when Supabase will pause my project?</strong></summary>

No. Supabase says free projects with "low activity over a 7-day period" are paused, but it does not publish a number, and the rule is about database activity. fumes shows the project status and the API request count for the last 7 days. Zero requests is flagged as "may pause". Anything more would be a guess.

</details>

<details>
<summary><strong>Why is Cloudflare showing "no billable usage rows"?</strong></summary>

The Billable Usage API is new (August 2026) and it is not yet clear whether free-plan accounts get rows. If you see this with real usage, please open an issue with the `ServiceName` values from `fumes cloudflare --json`, without your token.

</details>

<details>
<summary><strong>A meter I use is missing.</strong></summary>

Usage that fumes cannot match to a verified free limit is counted under "more meters with no known free limit" and listed in `--json` under `extras`. Adding a limit means adding an entry to `src/limits/<provider>.json` with the source URL and the date you checked it.

</details>

<details>
<summary><strong>Does it send my data anywhere?</strong></summary>

No. fumes talks only to the provider APIs listed above. There is no telemetry.

</details>

## Contributors

Thanks to everyone who has helped build fumes. Your avatar joins this wall automatically when your first pull request is merged.

<a href="https://github.com/SujalXplores/fumes/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=SujalXplores/fumes" alt="People who have contributed to fumes">
</a>

## Contributing

The easiest first contribution is a limit: if a free tier changed, fix the number in `src/limits/` and link the provider's page. Adding a provider is usually one file plus fixtures. [CONTRIBUTING.md](CONTRIBUTING.md) walks through both, and the [good first issues](https://github.com/SujalXplores/fumes/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) are a good place to start.

```sh
git clone https://github.com/SujalXplores/fumes && cd fumes
npm install
npm test        # builds, then runs node --test against recorded fixtures
```

## Like it?

If fumes caught a free tier before it ran dry, [give it a star ⭐](https://github.com/SujalXplores/fumes/stargazers). It helps other people find it.

## License

[MIT](LICENSE) © Sujal
