# Open Design — single-image deploy.
#
# One process serves the SPA + /api (NODE_ENV=production), and at RUNTIME it also
# compiles artifacts with Vite and renders screenshots with Chromium. So the image
# needs Node 22, the full Vite toolchain in node_modules (these are runtime deps of
# @open-design/core, not dev deps), and a system Chromium — which is why the base is
# the official Playwright image. Its tag MUST match the `playwright` version resolved
# in pnpm-lock.yaml (currently 1.60.0) or the preinstalled browser won't be found.

# ── builder: install everything + build web (Vite) and core (tsc) ───────────────
FROM mcr.microsoft.com/playwright:v1.60.0-noble AS builder

ENV CI=1
RUN corepack enable
WORKDIR /app

# Manifests first so dependency install caches independently of source changes.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN pnpm install --frozen-lockfile

# Source, then build: apps/web/dist (Vite) + packages/core/dist (tsc).
COPY . .
RUN pnpm build

# ── runtime: built outputs + the exact node_modules the build produced ──────────
FROM mcr.microsoft.com/playwright:v1.60.0-noble AS runtime

# cwd MUST be /app: production SPA serving resolves apps/web/dist relative to
# process.cwd() (packages/core/src/index.ts), and config resolves data/web paths
# relative to the compiled file at /app/packages/core/dist.
WORKDIR /app

ENV NODE_ENV=production \
    PORT=8787 \
    DATA_DIR=/app/data \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

# Copy node_modules wholesale (incl. node_modules/.pnpm relative symlinks, which
# survive COPY) — runtime Vite plugin / react / tailwind resolution depends on the
# exact pnpm layout. Then the built dist outputs and the manifests they reference.
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/apps/web/node_modules ./apps/web/node_modules
COPY --from=builder /app/packages/core/node_modules ./packages/core/node_modules
COPY --from=builder /app/apps/web/dist ./apps/web/dist
COPY --from=builder /app/packages/core/dist ./packages/core/dist
COPY --from=builder /app/packages/shared ./packages/shared
COPY --from=builder /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=builder /app/apps/web/package.json ./apps/web/package.json
COPY --from=builder /app/packages/core/package.json ./packages/core/package.json

EXPOSE 8787

# No dedicated health route yet; GET /api/projects returns 200 once the server is up.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/api/projects').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "packages/core/dist/index.js"]
