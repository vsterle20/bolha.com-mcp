# Contributing

Thanks for considering a contribution. This is an unofficial client for
[bolha.com](https://www.bolha.com), built by reading the site's own
server-rendered payloads.

## Ground rules

1. **Never invent Bolha details.** Every URL, parameter, filter key, id and field
   must come from something we actually observed on the live site. If you infer
   something, mark it UNCERTAIN in the notes.
2. **The website is correct; your assumptions are wrong.** When behaviour differs
   from expectation, fix the code, not the expectation.
3. **No silent failures.** If a parser stops matching the site, raise an error.
   Never return an empty list to paper over breakage.
4. **Read-only.** Do not add or test anything that writes to Bolha — no posting,
   messaging, favouriting or account changes.
5. **Don't hammer Bolha.** Concurrency limits, request pacing and caching are
   deliberate. Please keep them.

## Getting set up

```bash
npm install
npm run build
npm test                 # offline unit tests
npm run test:integration # live, read-only
npm run test:mcp         # live MCP checks
```

`npm run doctor` runs nine live checks and is the quickest way to confirm the site
still looks the way the code expects.

## Working on it

- `src/core/` — the client. All Bolha knowledge lives here.
- `src/parsing/` — reads Bolha's `window.__INITIAL_STATE__` payload.
- `src/cli/`, `src/mcp/` — thin front-ends over the same core. Never parse HTML
  in either; that logic belongs in `src/parsing/`.
- `research/` — the Obsidian knowledge base. Update the relevant note when you
  learn something new about the site.
- `BUGS.md` — if you find a bug, record it with symptom, cause, fix and the
  evidence, then add a regression test.

## Submitting a change

1. One logical change per commit, with a prefix: `feat:`, `fix:`, `test:`,
   `docs:`, `research:`, `hardening:`, `chore:`.
2. Add or update tests. A bug fix without a regression test will come back.
3. Run the full suite before you push.
4. Update the documentation your change affects — especially `research/` notes.

## Reporting a bug

Include the command you ran, the output you got, and what you expected. If the
site itself appears to have changed, that is the most valuable bug report of all —
say what broke and paste the URL.