# oss-contribution-sandbox
Test-only repository for verifying pull requests from an external contributor.

## Search

Use Node.js 22 or later. The local index is the default and does not use the network.
`node search.mjs --list` lists available providers, and `node search.mjs --help` shows usage.

```sh
node search.mjs asyncio
node search.mjs --provider parallel "Node.js test runner"
node search.mjs --provider parallel --site nodejs.org "Node.js test runner"
node search.mjs --provider parallel --site nodejs.org
```

Parallel is opt-in and uses [Parallel MCP](https://docs.parallel.ai/integrations/mcp/quickstart)
in its default Fast mode. Keyless search is free and rate-limited; no API key or
additional installation is needed. Selecting Parallel sends your query, derived
search keywords, optional site, and CLI name/version to Parallel. Network errors
are reported without falling back to local search.

`--site` accepts a bare domain and limits results to that domain and its
subdomains, even if the provider returns other sites. Results keep the same
JSON array of `{title, url}` objects as local search.

Use the comma-separated `SEARCH_PROVIDERS` environment variable to restrict
available providers in both listing and execution. For example,
`SEARCH_PROVIDERS=local node search.mjs --list` lists only `local`.
For proxies, Parallel uses Node's built-in fetch configuration (for example,
`NODE_USE_ENV_PROXY=1` on Node versions that support it).
