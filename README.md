# frags-ui

A web UI and a small local backend for [frags](https://github.com/fragshq/frags).
Paste or drop a plan (YAML or FML), see its diagram, fill in the detected inputs, run it, watch the
sessions go from waiting to done, and open the result JSON.

```
Browser (Next.js, :3000) --> Gateway (Node, 127.0.0.1:3001) --> frags web execute (private, random port + key)
                                   |
                                   +--> SQLite (data/frags-ui.db): workflows, runs, events
```

## Quick start (macOS, Node 22.13 or newer)

```bash
cd ~/Documents/work-dec-2026/frags-ui
npm install        # once
npm run setup      # once: builds the FML compiler into ./bin (needs Go)
npm start          # builds the UI on first run, then starts everything
```

Your browser opens the right page by itself once it prints READY (the address is also printed; use it exactly, with 127.0.0.1, not localhost). Set NO_OPEN=1 to skip opening the browser. Stop with Ctrl+C (this also stops frags).

The gateway finds the frags binary at `../frags-bin/frags` automatically. To use another one:
`FRAGS_BIN=/path/to/frags npm start`.

## Try it without an LLM

Run with frags' built-in `dummy` engine, which calls no model and needs no API key:

```bash
FRAGS_ENGINE=dummy npm start
```

In the UI choose Create new workflow, Load YAML sample (or Load FML sample), Create, Run.

For real runs, leave `FRAGS_ENGINE` unset; frags then uses your own config
(`.env` in `~/Library/Application Support/frags/` or next to the binary) and `tools.json` for MCP servers.
Secrets stay in those files; the browser never sees them.

## Check that everything works

```bash
FRAGS_ENGINE=dummy npm run smoke
```

Starts the gateway and the real frags, creates a workflow, runs it, streams events, cancels a run and
checks that foreign origins are rejected. It prints PASS or FAIL per check.

## What is where

| Path | Purpose |
| --- | --- |
| `app/`, `components/`, `lib/` | Next.js UI (React Flow diagram, ELK layout, CodeMirror, JSON viewer) |
| `gateway/server.mjs` | The backend: plan validation, FML compile, runs, SSE relay, SQLite |
| `scripts/start.mjs` | One-command start; `scripts/setup.mjs` builds `fml` |
| `test/smoke.mjs` | End-to-end test; `test/fake-frags.mjs` is a stand-in used only when the real binary can't run |
| `data/` | SQLite database (created on first run). Delete it to reset history |

## Settings (environment variables)

| Variable | Default | Meaning |
| --- | --- | --- |
| `FRAGS_BIN` | `../frags-bin/frags`, then `./bin/frags`, then PATH | frags executable |
| `FML_BIN` | `./bin/fml`, then PATH | FML compiler |
| `FRAGS_ENGINE` | unset | e.g. `dummy` to avoid any LLM call |
| `GATEWAY_PORT` / `UI_PORT` | 3001 / 3000 | ports |
| `FRAGS_URL`, `FRAGS_API_KEY` | unset | use an already running `frags web execute` instead of starting one |
| `DATA_DIR` | `./data` | where the database lives |

## Safety notes

- The gateway listens on 127.0.0.1 only, rejects other Host headers and other browser origins.
- frags itself has no bind-address option, so `frags web` listens on all interfaces on a random port, protected
  by a random API key that exists only in memory. macOS may ask whether to allow incoming connections: choosing Deny is fine.
- The gateway never forwards a `tools` field to frags (frags would let it launch arbitrary MCP servers).
- frags has no tool-approval step. The UI warns before running a plan that uses tools or pre-calls.
- `frags run` exits 0 even when a plan fails, so run status comes from frags' final event: a run succeeded only if a `result` event arrived.
- Runs are capped at 15 minutes by frags.

## Troubleshooting

- Banner says "frags is not running": check the terminal output; usually the binary path (`FRAGS_BIN`) or frags config.
- "FML compiler not found": run `npm run setup` (needs Go, https://go.dev/dl/).
- A skipped session (condition false, or a dependency failed) is shown as skipped once the run ends; frags emits no event for it.
- Reset everything: stop, delete `data/`, start again.
