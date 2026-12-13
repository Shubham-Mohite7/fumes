# What each provider's API gives fumes

Checked on 2026-12-13. fumes only reports what these APIs return. Where an API does not expose something, fumes says so in the output instead of estimating it.

## Vercel

- Endpoint: `GET https://api.vercel.com/v1/billing/charges?from=...&to=...` with an optional `teamId` or `slug`. [Docs](https://vercel.com/docs/rest-api/billing/list-focus-billing-charges)
- Response: FOCUS v1.3 rows as JSONL, one row per product per day. Days with no usage are left out, so fumes treats a missing day as zero.
- What fumes reads: `ChargeCategory` (only `Usage`), `ServiceName`, `ConsumedQuantity`, `ConsumedUnit`, `ChargePeriodStart`/`End`, `BillingPeriodStart`/`End`, `SubAccountName`, and `Tags`.
- Tags: the schema says `Tags` is an object with "the Vercel ProjectId and ProjectName information". The docs example renders it as `"[object Object]"`, so the exact key names come from the schema description, not a real example. fumes reads `ProjectName`, then `ProjectId`, and also accepts `Tags` as a JSON string.
- Roles: the docs list Owner, Member, Developer, Security, Billing and Enterprise Viewer. They do not say whether Hobby teams can call it. Not yet confirmed with a real Hobby token.
- Limits: from the [Hobby plan page](https://vercel.com/docs/plans/hobby). They are per team, not per project, so fumes shows one row per meter and names the project using the most of it (`ai-image-editor +2` means two more projects share that meter).
- Matching: rows are matched on `ServiceName` against the Hobby table's resource names. The docs example uses `Edge Requests`, while the Hobby table says `CDN Requests`, so both names map to the same limit. Units are converted only between known units (bytes to GB, ms to hours). If a unit does not compare, fumes shows the raw number with "unit not comparable".
- Period: Hobby has no billing cycle. The API says `BillingPeriodStart` falls back to calendar months in America/Los_Angeles, and fumes uses whatever period the rows carry.
- `vercel billing usage --json` exists ([docs](https://vercel.com/docs/cli/usage)) but has no limits or projections.

## Cloudflare

- Endpoint: `GET https://api.cloudflare.com/client/v4/accounts/{account_id}/billable-usage`. Token needs Billing Read. [API reference](https://developers.cloudflare.com/api/resources/billing/subresources/usage/), [announcement, Aug 3 2026](https://blog.cloudflare.com/billable-usage-api/)
- fumes sends no `from`/`to`. The reference says a custom range returns nothing unless it includes the billing cycle anchor day, and with no range the API returns the current billing period.
- Response: the standard envelope (`success`, `errors`, `messages`, `result`). Each record has `ServiceName`, `ServiceFamilyName`, `ConsumedQuantity`, `ConsumedUnit`, `ChargePeriodStart`/`End`, `BillingPeriodStart`, `CumulatedPricingQuantity`, and `ZoneId`/`ZoneName` when usage belongs to a zone.
- Limits: [Workers and KV](https://developers.cloudflare.com/workers/platform/pricing/), [D1](https://developers.cloudflare.com/d1/platform/pricing/), [R2](https://developers.cloudflare.com/r2/pricing/). Workers, KV and D1 free limits are per day and reset at 00:00 UTC, so fumes compares the latest reported day with the daily limit. R2 is monthly.
- Not confirmed:
  - Whether free-plan accounts get rows at all. The announcement says "all self-serve accounts" and "every usage-based product", but does not mention free usage.
  - The exact `ServiceName` and `ServiceFamilyName` strings. The only documented example is `Workers Standard` in family `Workers`. fumes matches on family, words in the name, and unit, and lists anything it cannot match under "no known free limit" in `--json`.
  - Whether rows are daily or one row per period. fumes checks each row's span and refuses to compare a period total with a daily limit.

## Supabase

- Projects: `GET https://api.supabase.com/v1/projects` returns `ref`, `name`, `organization_slug`, `status` and more. [Docs](https://supabase.com/docs/reference/api/v1-list-all-projects)
- Status values: `INACTIVE`, `ACTIVE_HEALTHY`, `ACTIVE_UNHEALTHY`, `COMING_UP`, `UNKNOWN`, `GOING_DOWN`, `INIT_FAILED`, `REMOVED`, `RESTORING`, `UPGRADING`, `PAUSING`, `RESTORE_FAILED`, `RESTARTING`, `PAUSE_FAILED`, `RESIZING`, `PROMOTING`. The API docs do not say which one means paused. Supabase's own dashboard code (`isProjectPaused`) checks for `INACTIVE`, so fumes shows `INACTIVE` as PAUSED.
- Plan: `GET /v1/organizations/{slug}` returns a `plan` field. The docs example shows `"free"`; other values are not listed. If the call fails, fumes treats the plan as unknown.
- Activity: `GET /v1/projects/{ref}/analytics/endpoints/usage.api-counts?interval=7day` returns buckets with `total_auth_requests`, `total_realtime_requests`, `total_rest_requests` and `total_storage_requests`. The token needs `analytics_usage_read`. [Docs](https://supabase.com/docs/reference/api/v1-get-project-usage-api-count). The docs page did not show the `interval` values; `7day` comes from a generated client listing `15min`, `30min`, `1hr`, `3hr`, `1day`, `3day`, `7day`.
- Pausing rule: free projects "that show low activity over a 7-day period are paused". Supabase does not publish a number, and the rule is about database activity. [Docs](https://supabase.com/docs/guides/platform/free-project-pausing)

What fumes does with that:

- Paused projects show as `PAUSED`.
- For active free projects it shows the API request count for the last 7 days. Zero requests is flagged "may pause".
- A non-zero count is shown as a plain number, not as "safe". Direct Postgres connections do not appear in these counts, and Supabase does not say how much activity is enough.
- If the analytics call fails (for example, the token lacks the scope), the row says "status only".
- Free-plan usage meters such as database size and egress are not in the Management API, so fumes has no Supabase meters.
