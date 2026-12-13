# fumes

**See how much of each free tier your side projects have used on Vercel, Cloudflare and Supabase, and when each one runs out.**

[Why](#why) · [Install](#install) · [Quick start](#quick-start) · [Commands](#all-commands) · [What it covers](#what-it-covers) · [Agents and cron](#works-with-your-agent-and-cron) · [FAQ](#faq)

```
$ FUMES_DEMO=1 fumes
fumes · DEMO, sample data · 3 providers · 6 projects · checked 14:02

  provider    project                 meter                 used of free     at this pace
  vercel      sample-image-editor +1  Fast Data Transfer    ▓▓▓▓▓▓▓░░░  71%  full in ~6 days
  vercel      sample-image-editor +2  CDN Requests          ▓▓▓▓▓░░░░░  48%  resets at period end
  vercel      sample-image-editor     Function Invocations  ▓▓▓░░░░░░░  34%  resets at period end
  cloudflare  account                 Workers Requests/day  ▓▓▓▓▓▓▓▓▓░  92%  resets 00:00 UTC
  cloudflare  account                 D1 Rows Read/day      ▓░░░░░░░░░  12%  resets 00:00 UTC
  cloudflare  account                 R2 Class B Ops        ▓▓░░░░░░░░  23%  resets at period end
  supabase    sample-habit-tracker    status                active           1,284 API requests in 7d
  supabase    sample-blog-comments    status                PAUSED           paused, resume it in the dashboard
  supabase    sample-landing          status                active           0 API requests in 7d, may pause
  + 1 more meter with no known free limit (listed in --json)

  3 warnings · 1 paused · fumes --json for agents and cron
```

This output is sample data from demo mode. Every name and number in it is made up.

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

From source:

```sh
git clone <this repo> && cd fumes
npm install
npm run build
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

## Contributing

Issues and pull requests are welcome. To work on it:

```sh
npm install
npm test        # builds, then runs node --test
npm run lint    # tsc --noEmit
FUMES_DEMO=1 node dist/src/bin.js
```

Tests run against recorded fixtures in `test/fixtures/`, so you do not need any accounts.

## License

[MIT](LICENSE)
