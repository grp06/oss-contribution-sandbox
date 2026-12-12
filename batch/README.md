# Batch search

Run `node search.mjs "node streams" "python asyncio"` from this folder. Each argument is a separate query. The output is a JSON array of query and results pairs in the original order.

Use `--list` to see available providers and `--provider local` to select the built-in offline index. Set `SEARCH_PROVIDERS` to a comma-separated allowlist to restrict which providers can be selected.

Run `npm test` with Node.js 22 or newer.
