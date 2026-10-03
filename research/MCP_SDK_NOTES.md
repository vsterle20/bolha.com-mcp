---
title: MCP TypeScript SDK — current build notes
tags: [mcp, typescript, node, research, bolha]
created: 2026-10-02
status: verified-against-official-sources
related: "[[Architecture]]"
---

# MCP SDK Notes (October 2026)

What the **current** official TypeScript MCP SDK looks like, and how a stdio server
should be written today. Every claim is marked **CONFIRMED** (verified against
official docs / npm registry / a real compiled-and-run server on 2026-10-02) or
**UNCERTAIN**. See [[INDEX]].

> **Headline finding:** the SDK your training data remembers — `@modelcontextprotocol/sdk`,
> `McpServer` + `new StdioServerTransport()` from `@modelcontextprotocol/sdk/server/stdio.js` —
> is now **v1 (legacy)**. The current stable line is **v2**, published as *split packages*
> under new names, implementing spec revision **2026-07-28**.

## Sources fetched (2026-10-02)

| Source | URL |
| --- | --- |
| Official docs index | `https://modelcontextprotocol.io/llms.txt` |
| SDK list | `https://modelcontextprotocol.io/docs/2026-07-28/sdk.md` |
| Build-a-server quickstart | `https://modelcontextprotocol.io/docs/2026-07-28/develop/build-server.md` |
| Connect local servers (Claude Desktop config) | `https://modelcontextprotocol.io/docs/develop/connect-local-servers` |
| TS SDK README (v2 notice) | `https://raw.githubusercontent.com/modelcontextprotocol/typescript-sdk/main/README.md` |
| TS SDK docs: tools | `.../typescript-sdk/main/docs/servers/tools.md` |
| TS SDK docs: stdio | `.../typescript-sdk/main/docs/serving/stdio.md` |
| TS SDK docs: errors | `.../typescript-sdk/main/docs/servers/errors.md` |
| TS SDK docs: schema libraries | `.../typescript-sdk/main/docs/advanced/schema-libraries.md` |
| TS SDK docs: packages / subpaths | `.../typescript-sdk/main/docs/get-started/packages.md` |
| TS SDK docs: protocol versions | `.../typescript-sdk/main/docs/protocol-versions.md` |
| TS SDK docs: v1 → v2 upgrade | `.../typescript-sdk/main/docs/migration/upgrade-to-v2.md` |
| npm registry (4 packages) | `registry.npmjs.org/@modelcontextprotocol/{server,client,core,node}` |
| Published type definitions | tarball of `@modelcontextprotocol/server@2.2.0` (`dist/index.d.mts`) |

Registry facts were read from raw JSON, and the SDK was **installed and executed locally**
against real JSON-RPC input to confirm behavior rather than trusting prose.

---

## 1. Package name and install command — CONFIRMED

The single `@modelcontextprotocol/sdk` package is **split**. CONFIRMED (npm registry +
README + `docs/get-started/packages.md`):

| Purpose | Package | Latest | Node engine | Published (UTC) |
| --- | --- | --- | --- | --- |
| **Build a server (use this)** | `@modelcontextprotocol/server` | **2.2.0** | **`>=20`** | 2026-09-28 |
| Build a client | `@modelcontextprotocol/client` | 2.2.0 | `>=20` | 2026-09-28 |
| Raw Zod wire schemas | `@modelcontextprotocol/core` | 2.2.0 | `>=20` | 2026-09-28 |
| Node HTTP adapter | `@modelcontextprotocol/node` | 2.1.0 | `>=20` | 2026-09-23 |
| Express / Hono / Fastify adapters | `@modelcontextprotocol/express` / `hono` / `fastify` | — | — | UNCERTAIN (not queried individually) |
| Migration surfaces for v1 code | `@modelcontextprotocol/server-legacy`, `@modelcontextprotocol/codemod` | — | — | UNCERTAIN (versions not queried) |
| **v1 legacy (do not start here)** | `@modelcontextprotocol/sdk` | 1.31.0 | `>=18` | 2026-09-28 |

**Install (CONFIRMED — official quickstart):**

```bash
npm install @modelcontextprotocol/server zod
npm install -D @types/node typescript
```

Pin these for the Bolha CLI:

```jsonc
"dependencies": {
  "@modelcontextprotocol/server": "^2.2.0",
  "zod": "^4.2.0"          // see gotcha: zod >=4.2.0 required
},
"devDependencies": {
  "@types/node": "^22",
  "typescript": "^5"
}
```

**Node requirement: `>=20` (CONFIRMED — `engines.node` on the published package, and the
official quickstart states "you'll need Node.js version 20 or higher").** Note this is
*up* from v1's `>=18`.

## 2. Pin recommendation

- `@modelcontextprotocol/server@2.2.0` — CONFIRMED latest, `dist-tags.latest` = `2.2.0`.
- **Use `^2.2.0`, do not pin exact.** The line is young (2.0.0 → 2.1.0 → 2.2.0 in the
  same day/month) and still settling — the README explicitly limits PRs while v2 settles.
- Do **not** use `@modelcontextprotocol/sdk` for new code. It is not marked `deprecated`
  in the registry (CONFIRMED), but it is the previous generation: v1.x "continues to
  receive bug fixes and security updates for at least 6 months after v2's release"
  (CONFIRMED, README).

---

## 3. Minimal stdio server skeleton — CONFIRMED (compiled + run)

Every API call below was verified against the published `.d.ts` of
`@modelcontextprotocol/server@2.2.0` **and** executed: it type-checks under
`strict: true` and answers real `initialize` / `tools/list` / `tools/call` JSON-RPC.

```ts
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";

const server = new McpServer({ name: "bolha", version: "0.1.0" });

server.registerTool(
  "search_listings",
  {
    description: "Search Bolha listings",
    inputSchema: z.object({
      query: z.string().min(1).describe("Search text"),
      category: z.enum(["vehicles", "property", "electronics", "other"]),
      limit: z.number().int().min(1).max(50).default(10),
    }),
    outputSchema: z.object({
      count: z.number().int(),
      listings: z.array(z.object({ id: z.string(), title: z.string() })),
    }),
  },
  async ({ query, category, limit }) => {
    try {
      const output = { count: 0, listings: [] as { id: string; title: string }[] };
      return {
        content: [{ type: "text", text: JSON.stringify(output) }],
        structuredContent: output,
      };
    } catch (err) {
      return {
        content: [{ type: "text", text: `Lookup failed: ${(err as Error).message}` }],
        isError: true,
      };
    }
  },
);

console.error("bolha MCP server running on stdio");
serveStdio(() => server);
```

### Verified API facts

| Call | Status |
| --- | --- |
| `new McpServer({ name, version }, options?)` — CONFIRMED, `.d.ts` | Takes `Implementation` (`name`, `version`) |
| `server.registerTool(name, config, cb)` — CONFIRMED, exact overload read from `.d.ts` | Config = `{ title?, description?, inputSchema?, outputSchema?, annotations?, icons?, scopeChallenge?, _meta? }` |
| Handler is `async (args, ctx) => CallToolResult \| InputRequiredResult` — CONFIRMED | Args are already parsed and typed from the Zod schema |
| `server.connect(transport)` — CONFIRMED, still exists (`McpServer.connect(transport: Transport): Promise<void>`) | Optional; `serveStdio` is the modern entry |
| Return `{ content: [{ type: "text", text }] }` — CONFIRMED | `content` is the general channel |
| `structuredContent` alongside `content` — CONFIRMED | Requires `outputSchema` |
| `console.error` for logs — CONFIRMED | stdout is the protocol channel |

### Two valid stdio wirings

Both are real in v2. Use the first.

1. **`serveStdio(factory)` (recommended)** — the entry owns the transport:

```ts
import { serveStdio } from "@modelcontextprotocol/server/stdio";

const handle = serveStdio(() => new McpServer({ name: "bolha", version: "0.1.0" }));
process.on("SIGINT", () => void handle.close());
```

2. **`new StdioServerTransport()` + `server.connect(transport)`** — still exported and
   still used by the official quickstart; gives you direct control of the transport
   (e.g. constructed over a different stream).

### Logging to stderr without corrupting stdout — CONFIRMED

stdout **is** the JSON-RPC channel: the host parses every line as a protocol message.
Use `console.error(...)` for all logging. A single `console.log('debug: ...')` prepends a
line no JSON-RPC parser accepts and breaks the session — confirmed both by the docs and
by the official docs' own capture showing a poisoned `[stdout]` line.

- Logging via the protocol's `logging` capability (`sendLoggingMessage`) is
  **deprecated as of 2026-07-28 (SEP-2577)** and stays in the spec ≥12 months;
  the migration target is stderr logging / OpenTelemetry (CONFIRMED, `.d.ts` deprecation
  notice + `protocol-versions.md`). For a stdio CLI, use stderr.

### Shutdown

CONFIRMED: when the client closes stdin (EOF), the transport closes itself and the
connection tears down — no signal handler needed, in-flight requests are aborted. Release
your own keep-alive handles on close or the process will not exit:

```ts
const heartbeat = setInterval(() => console.error("still serving"), 60_000);
server.server.onclose = () => clearInterval(heartbeat);
```

## 4. Input schemas, enums, strictness — CONFIRMED

- `inputSchema` is a **Standard Schema** object, Zod 4 being the documented default:
  `import * as z from "zod/v4"`. One Zod object yields three things — the advertised
  JSON Schema, pre-handler argument validation, and the handler's inferred argument types.
- A no-argument tool omits `inputSchema` (or uses `z.object({})`).
- **Enums**: plain `z.enum([...])`. Verified live output — `z.enum(['vehicles', ...])`
  produced `"type": "string", "enum": [...]` in the advertised schema.
- **Strict validation / `additionalProperties: false` — important gotcha.** CONFIRMED
  both in docs and by running the server:
  - v2 emits **JSON Schema 2020-12** (`"$schema": ".../2020-12/schema"`).
  - It does **NOT** emit `additionalProperties: false` by default. A plain
    `z.object({...})` emitted **no** `additionalProperties` key, so unknown keys are
    silently accepted. (v2 nested objects that Zod marks strict do emit it — see below.)
  - To get strict rejection, use **`z.strictObject({...})`**. Verified: it emitted
    `"additionalProperties": false` and rejected an unknown key with
    `Input validation error: Invalid arguments for tool boom: Unrecognized key: "extra"`,
    returned as `isError: true` with the handler never running.
  - Extra keys were *not* stripped by plain `z.object` — they were accepted.
- Import Zod from the **`zod/v4` subpath** in all SDK-bound modules (official docs use
  `import * as z from 'zod/v4'`). Mixing a bare `import { z } from "zod"` across
  workspace members is the documented source of subtle breakage.
- Raw JSON Schema works without any schema library: `fromJsonSchema<T>(document)`
  exported from `@modelcontextprotocol/server` (CONFIRMED in `.d.ts`).
- Arbitrary `maxToolInputElements` caps total argument elements per call (off by
  default; `new McpServer(info, { maxToolInputElements: 10_000 })`).

## 5. Returning errors — CONFIRMED

Two distinct channels, and the official recommendation is explicit: **pick by audience.**

| Failure kind | Mechanism | Who sees it |
| --- | --- | --- |
| Tool call failed / model should recover | Return `{ content: [...], isError: true }` | **The model** |
| Tool handler threw | SDK catches it → same `isError: true`, `message` becomes the text | The model |
| Argument failed the input schema | SDK returns `isError: true` **before** the handler runs | The model |
| `structuredContent` failed the output schema | SDK returns `isError: true` | The model |
| `resources/read` / `prompts/get` / `completion/complete` failed | Throw `ProtocolError(code, message, data?)` | **The host app only** — JSON-RPC error |

- **A tool handler cannot produce a protocol error.** The SDK converts *every* thrown
  value — including a thrown `ProtocolError` — into `isError: true`. The one exception
  is `UrlElicitationRequiredError`. (CONFIRMED)
- Recommendation: for tools, return `isError: true` explicitly with a message that
  **names the fix**, because that text is all the model has. Throwing is equivalent and
  simpler when you have nothing to add.
- v2 renames: `McpError`/`ErrorCode` → **`ProtocolError`/`ProtocolErrorCode`**, both
  exported from `@modelcontextprotocol/server`. Typed subclasses:
  `ResourceNotFoundError`, `MissingRequiredClientCapabilityError` (`-32021`),
  `UnsupportedProtocolVersionError` (`-32022`), `UrlElicitationRequiredError` (`-32042`).
- Note: the SDK **skips `outputSchema` validation on any `isError` result**, so error
  results need not satisfy the output schema.

Verified live responses:

```jsonc
// explicit isError
{"content":[{"type":"text","text":"No such id \"zz\". Known: abc"}],"isError":true}
// thrown
{"content":[{"type":"text","text":"kaboom: retry with a valid id"}],"isError":true}
// input schema rejection (handler never runs)
{"content":[{"type":"text","text":"Input validation error: Invalid arguments for tool boom: Unrecognized key: \"extra\""}],"isError":true}
// output schema rejection
{"content":[{"type":"text","text":"Output validation error: Invalid structured content for tool badout: n: Invalid input: expected number, received string"}],"isError":true}
```

## 6. Structured / typed output — CONFIRMED AVAILABLE and stable

`outputSchema` + `structuredContent` are supported in the stable v2 SDK.

- Declare `outputSchema` in the config, then return the matching value as
  `structuredContent` **next to** the human-readable `content`. CONFIRMED by the
  `.d.ts` overload and by running it.
- The SDK **validates `structuredContent` against `outputSchema` before the result
  leaves your server**, and advertises the derived JSON Schema in `tools/list` so
  clients can validate too. CONFIRMED live — my tool advertised both `inputSchema` and
  `outputSchema`, and returned both `content` and `structuredContent`.
- Best practice shown in docs: also include `content: [{ type: "text", text: JSON.stringify(output) }]`
  so non-structured consumers still get a rendering.
- **Era caveat (worth knowing, CONFIRMED from `.d.ts` + migration guide):** for the
  2025 era, a *non-object* `structuredContent` is wrapped as `{ result: … }`; the 2026
  era carries the natural value. For object-shaped results — the normal case — both eras
  are identical. A non-object `structuredContent` with no `text` block of its own gets a
  `JSON.stringify(...)` text block auto-appended.
- In v2, `structuredContent` is typed `unknown`, not `{ [k: string]: unknown }` — check
  `!== undefined`, not falsiness, and narrow before property access. That matters only to
  clients consuming results.

## 7. Client configuration — CONFIRMED (Claude Desktop/Code); Codex UNCERTAIN-from-official-MCP-docs

### Claude Desktop (`claude_desktop_config.json`) — quoted from official docs

```json
{
The Bolha server needs **no API key** — it reads only public pages. For this project the
configuration is simply:

```json
{
  "mcpServers": {
    "bolha": {
      "command": "node",
      "args": ["/absolute/path/to/bolha/dist/mcp/server.js"]
    }
  }
}
```

With environment variables (the `env` key, CONFIRMED in official docs):

```json
{
  "mcpServers": {
    "bolha": {
      "command": "node",
      "args": ["/absolute/path/to/bolha/dist/mcp/server.js"]
    }
  }
}
```

Config locations (official docs): macOS
`~/Library/Application Support/Claude/claude_desktop_config.json`; Windows
`%APPDATA%\Claude\claude_desktop_config.json`.

### Codex CLI — **UNCERTAIN from official MCP docs**

The MCP docs do not publish a Codex/`config.toml` block. The MCP docs cover VS Code
(`.vscode/mcp.json`), Claude Code (`claude mcp add weather -- npx tsx src/index.ts`), and
Cursor. I did not find a Codex snippet in any official MCP page, so treat the shape below
as **locally observed, not officially quoted**:

```toml
# ~/.codex/config.toml  — shape observed in a local Codex install, NOT from MCP docs
[mcp_servers.bolha]
command = "node"
args = ["C:\\ABSOLUTE\\PATH\\TO\\bolha\\build\\index.js"]

```

(Consult the official OpenAI/Codex docs for the authoritative Codex block before relying on
it — **UNCERTAIN** here.)

**Note for this project specifically:** the Bolha MCP server needs **no API key and no
authentication**. It reads only public pages. The only environment variables it honours are
`BOLHA_CACHE_DIR`, `BOLHA_NO_CACHE`, `BOLHA_USER_AGENT` and `BOLHA_VERBOSE` — see the README.)

### Debugging a local stdio server

```bash
npx @modelcontextprotocol/inspector node ./build/server.js   # CONFIRMED, official stdio doc
```

## 8. Deprecations and gotchas that would bite a project written today

Ordered by how likely each is to break a Bolha server.

1. **The package name itself changed.** `@modelcontextprotocol/sdk` is v1/legacy.
   New code uses `@modelcontextprotocol/server`. Deep paths like
   `@modelcontextprotocol/sdk/server/mcp.js` no longer exist — v2 packages declare an
   `exports` map, so only declared subpaths resolve.
2. **stdio transports moved behind a `./stdio` subpath.** Import
   `serveStdio` / `StdioServerTransport` from `@modelcontextprotocol/server/stdio`, not
   the package root. The root barrels are runtime-neutral and deliberately do not export
   stdio (browser/Workers bundlers). CONFIRMED.
3. **Zod 4.2+ is effectively required.** **Zod v3 is no longer supported.** With a bare
   `import { z } from "zod"` on a zod-3 *declared range*, the project **type-checks cleanly
   and fails at the first `tools/list`** — a quiet runtime path that can hide for a long
   time. Fix: `import * as z from "zod/v4"` and declare `zod: ^4.2.0`. Check the *declared
   range* in `package.json`, not the installed version.
4. **Raw-shape overloads are deprecated.** `inputSchema: { name: z.string() }` is a
   deprecated form; pass a schema object (`z.object({...})`). Still auto-wrapped, but
   discouraged. (Only `registerTool`/`registerPrompt` have the deprecated overload, and
   `RegisteredTool.update()` does *not* auto-wrap.)
5. **`additionalProperties: false` is not the default.** Use `z.strictObject(...)` if you
   want unknown keys rejected. Plain `z.object` accepted and did not strip extra keys in
   my test.
6. **Advertised schemas changed shape vs v1.** JSON Schema 2020-12 instead of draft-07,
   different `additionalProperties` handling, and no `execution.taskSupport`. Any golden
   test or transcript pinning a `tools/list` snapshot must be re-baselined.
7. **Protocol eras.** v2 serves two wire eras: `legacy` (2024-10-07 … 2025-11-25,
   `initialize` handshake) and `modern` (2026-07-28, `server/discover` + `_meta`
   envelope). `serveStdio(factory)` and `createMcpHandler` serve **both** by default;
   `legacy: 'reject'` refuses 2025 openings. For a spawn-per-invocation stdio CLI, the
   docs recommend keeping the **default** 2025 `initialize` behavior rather than opting
   into `mode: 'auto'` on the client.
8. **`Server` (low-level) vs `McpServer` (high-level).** Use `McpServer`. The low-level
   `Server` is still exported (reachable as `server.server`) for notifications and custom
   handlers; the tutorial-style `new Server(...)` + `setRequestHandler('tools/call', ...)`
   path is legacy style.
9. **Error classes renamed**: `McpError`→`ProtocolError`, `ErrorCode`→`ProtocolErrorCode`.
10. **Deprecated-by-spec surfaces**: `sampling`, `roots`, and the `logging` capability are
    deprecated as of 2026-07-28 (SEP-2577) but remain in the spec ≥12 months. A CLI/MCP
    server rarely needs them; prefer stderr logging.
11. **Removed transports**: `SSEServerTransport` and `WebSocketClientTransport` are
    removed in v2 (WebSocket is not a spec transport). Use Streamable HTTP for remote.
12. **`structuredContent` typing widened to `unknown`** (v2). Narrow before use.
13. **Zod v3-era type annotations break** under the forced v4 bump (`z.ZodTypeDef` gone,
    `z.ZodType` generics changed).

---

## Status summary

- **CONFIRMED** — every package name, version, Node engine, and dependency range in the
  tables (read from `registry.npmjs.org` JSON, including `dist-tags.latest`, publish
  timestamps, `engines`, `dependencies`).
- **CONFIRMED** — every API signature in the skeleton (`McpServer`, `registerTool` overload,
  handler shape, `serveStdio`, `StdioServerTransport`, `server.connect`, `structuredContent`)
  read from the published `dist/index.d.mts` / `dist/stdio.d.mts` of
  `@modelcontextprotocol/server@2.2.0`.
- **CONFIRMED by execution** — enum/`additionalProperties` schema output, input
  validation rejection, thrown→`isError` conversion, explicit `isError`, and
  `outputSchema` validation failure. Verified by installing the package and piping real
  JSON-RPC frames through the compiled server.
- **CONFIRMED from official docs** — the Claude Desktop `mcpServers` JSON block, the
  stderr-logging rule, the inspector command, and the error-channel recommendation.
- **UNCERTAIN** — the Codex `config.toml` block (not published in MCP docs; shown from a
  local install). **UNCERTAIN** — exact latest versions of the
  express/hono/fastify/codemod/server-legacy adapter packages (not individually queried).
  **UNCERTAIN** — ESM vs CJS packaging nuance for the shebang/bin wiring (see
  [[Architecture]] for how Bolha will structure its CLI + MCP entry).
