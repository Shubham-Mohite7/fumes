# Security policy

fumes handles API tokens for your Vercel, Cloudflare and Supabase accounts. We take reports about it seriously.

## Reporting a vulnerability

Please **don't open a public issue**. Use GitHub's private reporting: open the [Security tab](https://github.com/SujalXplores/fumes/security) and choose "Report a vulnerability". If that isn't available, contact the maintainer through the email on [@SujalXplores](https://github.com/SujalXplores)'s profile.

Include what you ran, what happened, and the version (`fumes --version`). You can expect a first reply within a few days.

## In scope

- A token showing up in any output, log, error message or `--json`.
- fumes sending a token anywhere other than the provider it belongs to.
- fumes making any request that changes something in your accounts. It should only ever read.

## Out of scope

- Anything that needs an attacker who already runs code as your user.
- Wrong or outdated free-tier limits. Please report those as normal issues with the "Limit correction" form.

## Supported versions

Fixes go into the latest release only.
