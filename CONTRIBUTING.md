# Contributing to the search sandbox

For every new feature, you must open an issue first. Wait for a maintainer to approve the proposed change by posting a standalone `/approve` comment on that issue before starting implementation or opening a pull request. Include the full GitHub issue URL in the PR body.

## Current contribution

Contribution scope: batch/

The current feature is an opt-in Parallel MCP web search provider for the independent batch search tool under `batch/`. The root command only handles one query. Its issue #5 and PR #6 are a separate contribution. Keep all changes for the batch tool under `batch/`. Begin both the issue title and the PR title with `batch: ` and name the provider. Describe the user need and proposed change in plain text.

Keep local search as the default, preserve input order, honor the provider allowlist, and add offline tests. Run `npm test` in `batch/` with Node.js 22 or newer and report the results in the PR.
