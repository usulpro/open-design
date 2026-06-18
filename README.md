# Open Design

A local-first, open-source clone of Anthropic's **Claude Design** (Anthropic Labs): describe a design in chat, watch it generate as live HTML on a canvas, and let a built-in visual feedback loop — render → screenshot → vision critique → iterate — refine it before you ever see "done".

- **No auth, no accounts.** Projects are separated only by URL (`/p/:projectId`). MVP by design.
- **Runs anywhere Node 22 runs**: locally for development, on a VPS as a single process serving the SPA + API.
- **Works without an API key**: a deterministic mock provider powers the full stack and both test loops; add `ANTHROPIC_API_KEY` for real generation.

How Claude Design works and how faithfully this clone reproduces it: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/DECISIONS.md](docs/DECISIONS.md) · [docs/research/](docs/research/).

## Quickstart

```bash
pnpm install
pnpm exec playwright install chromium   # eyes for the feedback loop + tests

cp .env.example .env                    # optionally add ANTHROPIC_API_KEY
pnpm dev                                # core → :8787, web → :5173
```

Open http://localhost:5173, create a project, prompt: *"A landing page for a small bakery"*. Watch the status line: generating → rendering → reviewing → fixing → accepted.

## How it works

```
prompt ─▶ generate React 19 + TS source (App.tsx, components, hooks)
            │
            ▼
        vite build (+Tailwind v4, singlefile) ─▶ build errors? ─▶ fix & rebuild
            │ one self-contained HTML
            ▼
        render in headless Chromium ──▶ console errors? ──▶ fix, rebuild, re-render
            │
            ▼
        verifier: screenshots (1440px + 375px) + axe-core + vision critique
            │ reject (issues)                              │ accept
            ▼                                              ▼
        targeted edits, loop (≤ N iterations)          save revision (bundle + source)
```

This reproduces Claude Design's leaked internals: the cheap `done` console-error loop and the `fork_verifier_agent` "silent verifier" (screenshots + layout probing, silent on pass).

## Commands

| Command | What |
|---|---|
| `pnpm dev` | core + web dev servers |
| `pnpm test:core` | test loop 1: storage, pipeline, API, real-Chromium renderer |
| `pnpm test:web` | test loop 2a: component/unit tests |
| `pnpm test:e2e` | test loop 2b: full-stack Playwright e2e (hermetic, mock provider) |
| `pnpm typecheck` / `pnpm build` | all packages |

Test loop details for humans and coding agents: [docs/TESTING.md](docs/TESTING.md). Agent conventions: [CLAUDE.md](CLAUDE.md) + `.claude/skills/`.

## Deploying to a VPS

### Docker (recommended)

One image, one process: it serves the SPA + `/api`, and compiles artifacts (Vite) and
renders screenshots (Chromium) in-process. The base is the official Playwright image, so
Chromium and its system libraries are already inside — no host setup beyond Docker.

```bash
git clone <repo> open-design && cd open-design
cp .env.deploy.example .env        # add your OPENROUTER_API_KEY (or switch to anthropic)
docker compose up -d --build       # → http://<host>:8787 (SPA + /api, same origin)

docker compose logs -f             # wait for "[open-design core] listening ... serving SPA"
```

- **Data** lives in the named volume `open-design-data` (mounted at `/app/data`). Back it up
  and you've backed up every project, artifact, and screenshot. It survives `up`/`restart`.
- **Update:** `git pull && docker compose up -d --build`.
- **TLS / domain:** the container only exposes `:8787` — put nginx, Caddy, or Cloudflare in
  front for HTTPS. The SPA talks to `/api` on the same origin, so no extra proxy config is
  needed beyond forwarding to `:8787`.
- **Config** is all env (`.env`): provider/keys, per-role models, QA-loop tuning, `PORT`.

### Manual (systemd)

```bash
# on the server (Node 22+, pnpm)
git clone <repo> open-design && cd open-design
pnpm install
pnpm exec playwright install --with-deps chromium
pnpm build

ANTHROPIC_API_KEY=sk-ant-... NODE_ENV=production node packages/core/dist/index.js
# → one process on :8787 serving both the SPA and /api
```

systemd unit (`/etc/systemd/system/open-design.service`):

```ini
[Unit]
Description=Open Design
After=network.target

[Service]
WorkingDirectory=/opt/open-design
Environment=NODE_ENV=production
Environment=PORT=8787
EnvironmentFile=/opt/open-design/.env
ExecStart=/usr/bin/node packages/core/dist/index.js
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

Put Caddy or nginx in front for TLS. Artifacts and projects live in `data/` — back up that directory and you've backed up everything.

## Status & roadmap

MVP scaffold: chat → pipeline → canvas with revisions works end-to-end. Claude Design parity roadmap (inline element comments, tweak sliders, design-system extraction, export bundles, clarifying-question quiz): [docs/ARCHITECTURE.md §8](docs/ARCHITECTURE.md).
