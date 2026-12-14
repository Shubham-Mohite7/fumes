# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- `fumes` and `fumes <provider>`: one table of free-tier usage across Vercel, Cloudflare and Supabase.
- Vercel: Hobby limits read from `GET /v1/billing/charges`, grouped per team with the top project named.
- Cloudflare: Workers, KV, D1 and R2 free limits read from the Billable Usage API.
- Supabase: project status, PAUSED flag, and 7-day API request counts for free projects.
- Pace projection from the last 7 days of daily usage (`--since` to change the window).
- `--json` output and exit codes for agents and cron.
- `fumes watch --warn <pct>`: single check that exits 2 when a meter passes the threshold.
- `fumes doctor`: shows which providers are configured and reachable without showing tokens.
- Demo mode (`FUMES_DEMO=1`) with clearly labelled sample data.
- `--sort used`: order table rows by percent used, highest first, with Supabase status rows last.
- `fumes completion <shell>`: shell completion scripts for bash, zsh and fish.
