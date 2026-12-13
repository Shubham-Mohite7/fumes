#!/usr/bin/env node
import { loadConfig, redact, secretsOf } from "./config.js";
import { main } from "./cli.js";

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (e: unknown) => {
    const msg = redact(e instanceof Error ? e.message : String(e), secretsOf(loadConfig()));
    process.stderr.write(`fumes: unexpected error: ${msg}\n`);
    process.exitCode = 1;
  },
);
