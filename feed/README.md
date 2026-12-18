# Feed enrichment

Pipe JSON Lines records with a string ID and query into the local search index. Each output line contains the same ID and a list of title and URL pairs. Requires Node.js 22 or newer.

```sh
printf '%s\n' '{"id":"job-1","query":"streams"}' | node search.mjs
node search.mjs --list
```

Use `SEARCH_PROVIDERS` to specify a comma-separated allowlist of enabled providers.

## Parallel web search (optional)

Local search stays the default. Pass `--provider parallel` to search the web with the keyless Parallel MCP server at `https://mcp.parallel.ai/mcp`. No API key is needed. Only each record's query is sent; IDs and other fields stay local, and output keeps the input order.

```sh
printf '%s\n' '{"id":"job-1","query":"node streams backpressure"}' | node search.mjs --provider parallel
printf '%s\n' '{"id":"job-1","query":"node streams"}' | node search.mjs --provider parallel --timeout 10000
```

Requests time out after 30 seconds by default. To disable the provider, leave `parallel` out of `SEARCH_PROVIDERS`, for example `SEARCH_PROVIDERS=local`. Parallel's terms and privacy policy apply to queries sent to it.
