# Push preparation

Verified on 2026-10-03. Build, 67 offline tests, 53 live integration tests, 48 checks against a freshly launched MCP server, and 9 doctor checks pass.

## Publication source

Use the clean-history repository at `tmp/publication-ready`, not this original repository. The original history is preserved locally and contains previously tracked bulk third-party research data. The publication copy is a snapshot of the corrected tracked tree with a new root commit; it contains no earlier history or remote.

Bulk seller/tag/store/category sitemaps, Bolha's bundled JavaScript, and the research helper are excluded from the publication tree and remain local in the original workspace. BUG-021 and BUG-022 are fixed; BUG-023 is resolved for the clean publication copy, not by rewriting the original history.

## GitHub metadata

Metadata targets `vsterle20/bolha.com-mcp`, using the authenticated GitHub account observed during preparation. The repository was not created, no remote was added, and nothing was pushed. Change these metadata links if choosing a different owner or repository.

## MCP freshness

The 11 attached Bolha tools were smoke-tested, but an already-running MCP process can retain earlier code. The automated MCP suite launches the newly built server and verifies all 11 tools. Restart or reconnect the configured Bolha MCP before using the updated implementation interactively; no tools or schemas changed in this audit.

## Before publishing

- Use only the clean publication copy, after reviewing its tree and single-commit history.
- Create the intended GitHub repository and add its remote only when explicitly authorised.
- GitHub Actions itself has not run yet because nothing has been pushed. The schedule is now under `on.schedule`, and offline CI runs for every branch.
- npm publishing is separate and was not attempted. Check name availability before publishing `bolha`.

Known limitations remain documented: unresolved dynamic filter choices, approximate regional radius outside real estate, heuristic seller parsing, mostly unavailable ratings, and no write operations.
