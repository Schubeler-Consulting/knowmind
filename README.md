# knowmind


<!-- mcp-name: io.github.Schubeler-Consulting/knowmind -->

![Claude Code stores a fact in knowmind; Codex recalls it in a new session](https://raw.githubusercontent.com/Schubeler-Consulting/knowmind/master/docs/assets/knowmind-demo.gif)

**Every new AI session starts from zero.** knowmind stores knowledge once and recalls it in every AI tool you connect.

- **One memory for all AI tools:** store in Claude Code, recall in Codex, Cursor or any other MCP client that runs a local (stdio) server.
- **Setup in one command:** `npx -y knowmind@latest connect --yes` confirms a short code in your browser; no access key to copy.
- **Recall before every prompt:** `knowmind init` sets this up in Claude Code and Codex.
- **Typed knowledge graph:** a fixed set of edge types; catch-all relations are rejected at write time.
- **Bitemporal history with provenance:** corrections never overwrite, and every fact keeps its source and confidence.
- **Hosted in Germany:** Hetzner, Nuremberg data center, tenant isolation. The CLI and MCP server in this repository are Apache-2.0.

**The free tier is permanently free and requires no payment details.** The API, CLI, and MCP server are included in every tier.

[![npm](https://img.shields.io/npm/v/knowmind)](https://www.npmjs.com/package/knowmind) · [knowmind.de](https://knowmind.de)

## Let your agent set it up

Tell your AI agent (Claude Code, Codex, Gemini CLI, Cursor, Mistral Vibe or any agent with a terminal):

> Set up knowmind by following https://knowmind.de/agent

The agent runs one command:

```
npx -y knowmind@latest connect --yes
```

It opens your browser with a short code. Check that the code matches and click “Allow” (create a free account there first if you have none). The command stores the access key in `~/.knowmind/config.json` only, adds knowmind to every AI tool it finds on this computer (Claude Code, Mistral Vibe, Cursor, VS Code, Windsurf, Antigravity, Zed, Claude Desktop, Gemini CLI, Codex), runs `knowmind init`, checks the connection and does one test recall. No key to copy, none in the chat or in config files. You can revoke the key at any time under knowmind.de → Dashboard → API tokens. Exit codes: 0 connected, 1 error, 3 not allowed yet (run it again, it keeps waiting for the same code), 4 denied or expired.

## Connect your AI tool in three steps

1. Create a free account at [knowmind.de](https://knowmind.de) and generate an access token: Dashboard → API tokens.
2. Store the token locally:

```
npx -y knowmind login --token kmt_xxxxxxxx
```

3. Wire up your client:

**Claude Code** (one command)
```
claude mcp add knowmind --env KNOWMIND_TOKEN=kmt_xxx -- npx -y knowmind@latest mcp
```

**Cursor** (`~/.cursor/mcp.json`) — the same `mcpServers` block works for Claude Desktop, Windsurf and Gemini CLI in their config files; Zed expects it under `context_servers`:
```json
{
  "mcpServers": {
    "knowmind": {
      "command": "npx",
      "args": ["-y", "knowmind@latest", "mcp"],
      "env": { "KNOWMIND_TOKEN": "kmt_xxx" }
    }
  }
}
```

**Any other MCP client**: knowmind is a standard MCP server over stdio (`npx -y knowmind@latest mcp`). On Windows, `npx -y knowmind install <ide>` is the better way: if `pythonw.exe` from Python 3.10 to 3.14 sits in its default location (`%LOCALAPPDATA%\Programs\Python\Python3…` or `C:\Python3…`), the entries it writes start the server without a console window; Codex and the printed Claude Code command use `npx` directly. If you configure by hand and `npx` does not start directly, use `"command": "cmd"`, `"args": ["/c", "npx", "-y", "knowmind@latest", "mcp"]`; clients without a console of their own then open a window with each tool call.

`npx -y knowmind install <ide>` writes this configuration for you, for example `cursor`, `vscode`, `windsurf`, `zed`, `claude-desktop`, `gemini` or `codex`; `npx -y knowmind install list` shows all clients. For Claude Code it prints the `claude mcp add` command instead, and `--project` writes `.mcp.json` in the current folder. Without `--token`, install uses the key saved by `knowmind login`: the entry carries no key, and the server reads it from `~/.knowmind/config.json`. With no saved key it writes a reference to `KNOWMIND_TOKEN`, and VS Code asks for the key in an input field on first start.

**Local models** (LM Studio, Jan, AnythingLLM, Ollama front ends): add `"--profil", "lokal"` after `"mcp"` in `args`, or set `KNOWMIND_MCP_PROFIL=lokal`. knowmind then offers only recall and store, about 600 tokens of tool descriptions instead of about 12,300, so a model with a small context window can still answer the first question. Set the model's context length to at least 32,768 tokens anyway.

Clients that cannot read the token from the environment get a placeholder to replace with your token. Running `install` again updates only the knowmind entry and keeps a token you entered; before it changes a file, it saves a copy next to it.

`npx -y knowmind init` sets up memory hygiene in your client: a Claude Code hook that recalls before every prompt (init asks whether in this project only, the default, or in all projects; `--global`/`--project` decide without asking, `--uninstall-hook` turns it off), the same recall as a `BeforeAgent` hook in Gemini CLI 0.26.0 or later (`--client gemini-cli`, same scope choice: `./.gemini/settings.json` by default, `~/.gemini/settings.json` with `--global`; Gemini CLI runs project hooks only in trusted folders), and hooks that, when a turn contained something worth keeping (a deploy or commit, a new rule, an architecture decision, changed code or configuration) and nothing was stored yet, ask the model to store it before the turn ends, a rule file in Cursor, and a block in `AGENTS.md` that tells Codex when to ask knowmind and what to keep. Since 0.4.10 Codex gets the same recall as a `UserPromptSubmit` hook (`./.codex/hooks.json` by default, `~/.codex/hooks.json` with `--global`); Codex runs a new hook only after you approve it once with `/hooks`. The recall hooks send the header `X-Knowmind-Herkunft: automatisch` with each recall, CLI commands send `X-Knowmind-Herkunft: cli`, so knowmind can tell automatic recalls from deliberate ones; the header carries no identifier.

## How knowmind stores facts

- **Bitemporal history.** Every fact carries two time axes: when it was true and when it was recorded. Corrections never overwrite the original; the old statement stays queryable with the date it stopped being valid, so you can reconstruct what the system knew on any given day.
- **Provenance and confidence per fact.** New facts require a confidence level and keep a link to their source. Older facts without a confidence level are marked as such.
- **Typed knowledge graph.** Entities and relations use a restricted set of edge types; catch-all relations are rejected at write time.
- **Operated in the EU, isolated per tenant.** The service runs on Hetzner in Nuremberg, Germany, with tenant isolation, a public data processing agreement, and a subprocessor list at [knowmind.de/legal/avv](https://knowmind.de/legal/avv). Access logs are hash-chained and externally timestamped (RFC 3161).

knowmind is a hosted service; there is no self-hosted community edition. If you need self-hosting, one of the projects below will serve you better. knowmind is made for the people and teams that need an operated memory service with an audit trail in the EU.

## Pricing

| Tier | Price | For whom |
|---|---|---|
| Free | €0 | individuals and evaluation |
| Pro | €15/month or €150/year | individual professionals |
| Team | €99/month | teams with shared memory |
| Business | €349/month | larger teams |
| Enterprise | from €1,000/month | organizations with on-premise requirements |

The free tier costs €0 and includes 2,500 memories and 1 user. Access is logged in every tier and kept for 30 days in the free tier; the log can be viewed in the dashboard from Pro.

How that compares (vendor pricing pages, checked 2026-09-05):

| Product | Free tier | First paid tier | Self-hosting |
|---|---|---|---|
| knowmind | €0, 2,500 memories | Pro, €15/month | no (Enterprise on-premise option) |
| Mem0 | 10,000 entries, 1,000 retrievals/month | $19/month | yes (Apache-2.0) |
| Zep | 10,000 credits/month | $125/month | Graphiti open source; Zep as BYOC |
| cognee | 1M tokens, 1 workspace | $2.50 per 1M tokens | yes |
| Letta | limited agents, own keys | $20/month | yes (per vendor) |
| Supermemory | ~$5 usage included | $19/month | from Scale tier |

Details and current prices: [knowmind.de/pricing](https://knowmind.de/pricing).

## Commands

```
npx -y knowmind search "Where does the staging deploy run?"
npx -y knowmind upload notes.md --title "Meeting notes 2026-05-12"
npx -y knowmind stats
npx -y knowmind health
npx -y knowmind status --line   # one-line status for your AI tool's statusline
npx -y knowmind sync ./openwiki  # pages in Open Knowledge Format keep their review data
npx -y knowmind --version
```

`upload` and `sync` let knowmind.de compute the embeddings. To compute them on your own machine
instead, install the optional library next to knowmind: `npm install -g knowmind @huggingface/transformers`
(about 140 MB, plus the model on first use).

If a file records something that happened before it was written, put the time in its frontmatter:
`valid_from: 2026-12-20T22:47:00+01:00`. `sync` sends it along, and the new version counts as valid from then.
A value that is not later than the file's last sync is ignored, so a stale entry does no harm.

### Knowledge in Open Knowledge Format

`knowmind sync` reads folders in the Open Knowledge Format (OKF 0.1 and 0.2),
such as the `openwiki/` folder that OpenWiki creates in a repository.

Every search hit then carries the page's `status` (`stable` if the page sets
none), its trust tier as defined by OKF (`trust`: `unverified`,
`machine-confirmed` or `human-reviewed`) and how many sources it lists. If the
page provides them, the hit also carries who or what generated the page
(`generated`), its last five verifications (`verified`), the time after which
it counts as stale (`stale_after`) and its first ten sources (`sources`). The
full header stays part of the document.

Inside a bundle, directory listings (`index.md`) and logs (`log.md`) are not
imported. knowmind recognizes a bundle by `okf_version` in its root `index.md` or by the
files OpenWiki keeps there. If it finds neither, `--okf` treats the folder you
sync as a bundle.

## Available Tools

Fifteen tools over MCP. Every one works against your own workspace; the server
never sees another tenant's data.

### Reading

**`knowmind_recall_memories`** — Search your memory and get the passages that answer a
question, ranked. Combines keyword search, vector similarity and the knowledge
graph, then reranks with a cross-encoder.
`query` (string, required) · `k` (integer, default 5, max 20) · `hops` (integer,
default 2 — how far to follow graph edges from a hit)
*Usage:* your AI tool asks "Which database does the billing service use?" before
answering, instead of guessing.
*Errors:* returns an empty result set when nothing matches — never an invented
answer.

**`knowmind_recall_at_time`** — The same search, but as your memory stood on a
given date. Facts superseded after that date are excluded; facts that were valid
then are returned even if they are no longer true.
`query` (string, required) · `as_of` (ISO date or timestamp, required in
practice) · `k` (integer, default 5)
*Usage:* "What was our pricing in March?" — answers from the state of that day,
not today's.
*Difference from `knowmind_recall_memories`:* use `recall` for what is true now, and
`recall_at_time` for what was true then. Asking `recall` about the past returns
today's facts.

**`knowmind_list_recent`** — The most recently added entries, newest first.
`k` (integer, default 10)
*Usage:* a quick look at what landed in memory during this session.

**`knowmind_list_relations`** — All typed edges attached to one entry, in both
directions.
`memory_id` (string, required)
*Usage:* "What does this contract connect to?" before changing or superseding it.
*Errors:* unknown id returns an error, not an empty list.

**`knowmind_get_schema`** — The entity classes and relation types this workspace
accepts. No parameters.
*Usage:* call it before `knowmind_upsert_entity` or `knowmind_link_entities` to use a type the
server will accept, rather than inventing one.

**`knowmind_list_inferred`** — Relations that wait for a human decision: relations knowmind
inferred from a text, and relations that start from a document although their type needs a
person, organisation or similar. Each comes with its review state, both connected entries, its
source and the entry that supports it.
`status` (`open`, `confirmed` or `rejected`, optional) · `limit` (integer, default 50, max 200) ·
`offset` (integer, default 0)
*Usage:* review what the graph learned on its own. Open relations do not feed the derivation
rules until someone confirms them.

**`knowmind_get_stats`** — Size of the corpus: documents, chunks, entities, edges.
No parameters.

**`knowmind_get_health`** — Whether the service and its stores are reachable. No
parameters.
*Usage:* a status line, or a check before a long ingest.

### Writing

**`knowmind_store_memory`** — Store a short fact, decision or note. Stays as one
unit; it is not split.
`content` (string, required) · `title` (string) · `memory_type` (string, e.g.
`semantic`, `episodic`) · `tags` (array of strings) · `source` (string) ·
`domain` (string) · `relations` (array — edges to create along with the entry)
*Usage:* "We decided to keep the monolith until Q3" after a meeting.
*Errors:* rejected with 422 when the text contains what looks like a password or
an access key. Store a pointer instead, not the secret.

**`knowmind_upload_document`** — Store a longer text as a document. It is split
into passages, embedded, and becomes searchable through `knowmind_recall_memories`.
`content` (string, required) · `title` (string) · `source` (string) ·
`relations` (array)
*Usage:* meeting minutes, a specification, a handbook chapter.
*Difference from `knowmind_store_memory`:* one sentence you want back verbatim is
a memory; a page you want searched is a document. A long text stored as a memory
is retrieved as one block, which crowds out other results.

**`knowmind_update_fact`** — Supersede a fact that has changed. The old version
keeps its validity window and stays auditable; nothing is deleted.
`target_id` (string, required) · `new_title` (string, required) · `new_content`
(string, required) · `update_reason` (string)
*Usage:* a price, a deadline or a responsibility changed. Never overwrite —
supersede, so "what did we believe in July" stays answerable.
*Errors:* unknown `target_id` is rejected.

**`knowmind_upsert_entity`** — Create or update a typed entity (a person, a company, a
product) with aliases.
`name` (string, required) · `entity_class` (string, required — see
`knowmind_get_schema`) · `description` (string) · `aliases` (array of strings)
*Usage:* give "ACME Ltd." its aliases so a question about "ACME" finds it.
*Errors:* a class outside the schema is rejected.

**`knowmind_link_entities`** — Create a typed edge between two entries, with a confidence
value.
`from_id` (string, required) · `to_id` (string, required) · `rel_type` (string,
required — see `knowmind_get_schema`) · `confidence` (number 0–1)
*Usage:* connect a contract to the client it belongs to. The inverse edge is
created for you.

**`knowmind_unlink_entities`** — Remove a typed edge.
`from_id`, `to_id`, `rel_type` (all required)
*Usage:* an edge created in error. The entries themselves stay.

**`knowmind_review_inferred`** — Record a decision on one relation from
`knowmind_list_inferred`. `confirm` lets it feed the derivation rules; `reject` ends the
relation, its reverse and every relation derived from it (`valid_to` is set, nothing is
deleted); `undo` takes a rejection back.
`edge_id` (string, required) · `decision` (`confirm`, `reject` or `undo`, required) ·
`evidence` (string, optional — id of the entry that supports the decision)
*Usage:* after reviewing the list. Returns the state before and after and how many reverse and
derived relations were affected.

### On deleting

There is no delete tool, and that is deliberate. Facts are superseded
(`knowmind_update_fact`), edges are removed (`knowmind_unlink_entities`), and the history
stays auditable. Deleting an entire workspace including its data is a
self-service action in the web interface at
[knowmind.de](https://knowmind.de) — it is not something an agent should be able
to do by calling a tool.


### Older tool names

Seven tools were renamed on 12 September 2026 so that every name follows
`knowmind_<verb>_<object>` and says whether it reads or writes. The previous
names keep answering unchanged, without an end date, so existing
configurations need no change. Discovery lists only the new names:

| until now | from now on |
| --- | --- |
| `knowmind_recall` | `knowmind_recall_memories` |
| `knowmind_health` | `knowmind_get_health` |
| `knowmind_stats` | `knowmind_get_stats` |
| `knowmind_schema` | `knowmind_get_schema` |
| `knowmind_entity` | `knowmind_upsert_entity` |
| `knowmind_link` | `knowmind_link_entities` |
| `knowmind_unlink` | `knowmind_unlink_entities` |

`knowmind_entity` became `upsert`, not `get`: it creates the node or returns
the existing one. Nothing else about the tools changed — same parameters,
same behaviour.

### Discovery

`GET https://knowmind.de/api/mcp/v1` returns name, version, protocol version and
the full tool list with input schemas — without a token. Directory crawlers and
inspectors can read the complete surface anonymously; only `tools/call` requires
a key.

## Links

[Documentation](https://knowmind.de/docs) · [Pricing](https://knowmind.de/pricing) · [Data processing agreement](https://knowmind.de/legal/avv) · [Privacy](https://knowmind.de/legal/datenschutz)

---

Die deutsche Fassung steht in [README.de.md](README.de.md).
