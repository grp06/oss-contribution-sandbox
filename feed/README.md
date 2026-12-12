# Feed enrichment

Pipe JSON Lines records with a string ID and query into the local search index. Each output line contains the same ID and a list of title and URL pairs. Requires Node.js 22 or newer.

```sh
printf '%s\n' '{"id":"job-1","query":"streams"}' | node search.mjs
node search.mjs --list
```

Use `SEARCH_PROVIDERS` to specify a comma-separated allowlist of enabled providers.
