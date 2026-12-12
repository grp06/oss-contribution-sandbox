# Contributing to the search sandbox

For every new feature, you must open an issue first. Wait for a maintainer to approve the proposed change by posting a standalone `/approve` comment on that issue before starting implementation or opening a pull request. Include the full GitHub issue URL in the PR body.

## Current contribution

Contribution scope: feed/

Add an optional Parallel MCP web search provider to the independent JSON Lines enrichment tool under `feed/`. Earlier single-query and batch work (#5 through #8) covers separate tools. Only edit files in `feed/`. Start both issue and pull request titles with `feed: ` and include the provider name. Describe the need and approach in plain language.

Keep local search as the default. Honor the allowlist in discovery and execution. Preserve each input ID and its order, and send only search terms to the provider. Add offline tests and run `npm test` with Node.js 22 or newer in `feed/`. Report the results in the pull request.
