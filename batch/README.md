# Batch search

Run `node search.mjs "node streams" "python asyncio"` from this folder. Each argument is a separate query. The output is a JSON array of query and results pairs in the original order.

Use `--list` to see available providers and `--provider local` to select the built-in offline index. Set `SEARCH_PROVIDERS` to a comma-separated allowlist to restrict which providers can be selected.

Local search is the default. For keyless web results, opt into the [Parallel MCP](https://docs.parallel.ai/integrations/mcp/quickstart) provider:

```sh
node search.mjs --provider parallel "node streams site:nodejs.org" "python asyncio"
```

No setup or API key is required. Parallel receives each query as a search objective and two focused keyword queries; the keyless service is rate-limited and uses Fast mode by default. Add `site:example.com` within a query (or use it on its own) to limit results to that domain and its subdomains. Both providers return the same JSON format. If Parallel fails, the command reports the error rather than falling back to local results.

Run `npm test` with Node.js 22 or newer.
