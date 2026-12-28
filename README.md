# route-planner
Project to plan routes in advance and suggest potential routes for future runs.

## Structure

This is a [Bun](https://bun.sh) workspace monorepo:

| Package | Path | Stack | Default URL |
|---|---|---|---|
| Frontend | `frontend/` | React 18 + Vite + TypeScript | http://localhost:5173 |
| Backend | `backend/` | Express + TypeScript (hexagonal architecture) | http://localhost:3000 |

## Prerequisites

- [Bun](https://bun.sh) (scripts and lockfile are Bun-based)

## Install

From the repository root:

```bash
bun install
```

## Run in development

Start both apps from the root:

```bash
bun run dev
```

Or start them separately in two terminals:

```bash
bun run dev:backend    # API on http://localhost:3000
bun run dev:frontend   # UI on http://localhost:5173
```

Verify the backend is up:

```bash
curl http://localhost:3000/healthcheck
```

## Build and run for production

```bash
bun run build            # builds frontend (Vite) and backend (bun build -> backend/dist)
bun run start:backend    # runs backend/dist/server.js on port 3000
bun run start:frontend   # previews the built frontend (vite preview)
```

> `start:frontend` uses `vite preview`, which is meant for local previewing, not production hosting.

## Test and type-check (backend)

```bash
bun run --cwd backend test
bun run --cwd backend type-check
```

## Browser tests

Install Chromium once with `bunx playwright install chromium`, then run `bun run --cwd frontend test:e2e`. Screenshot tests use example responses; an integration test also sends a request through Vite to a backend using fixture map data. Map tiles are loaded from OpenStreetMap and require network access. Screenshots are saved under `frontend/test-results/`.

## Import OpenStreetMap data

The backend build initializes a local OSM snapshot from Overpass when needed. To refresh it explicitly:

```bash
bun run --cwd backend import:osm
```

The import uses the Quebec City region by default and writes `backend/data/osm/quebec-city.json`. Configure it with:

- `OSM_BBOX=south,west,north,east`
- `MAP_DATA_FILE=/absolute/path/or/path-relative-to-working-directory`
- `OSM_OVERPASS_ENDPOINT=https://overpass-api.example`

Public Overpass instances are shared services, so avoid frequent or large repeated imports. Include a buffer around the area where routes will be generated.

## Routing API

`POST /route` generates a 5 km round trip within 10% of the target distance. It accepts:

```json
{ "startPoint": { "lat": 46.8139, "lon": -71.208 } }
```

The server returns ordered route waypoints and the actual distance. It returns `422` when no route meets the distance constraint.

`POST /download/gpx` exports waypoints as a GPX attachment. Its request body is:

```json
{ "waypoints": [{ "lat": 46.8139, "lon": -71.208 }] }
```

It requires at least two waypoints and returns `application/gpx+xml` as `route.gpx`.

Routing uses the local OSM snapshot and restarts are required after replacing or refreshing it. `GET /map-data` exposes the imported snapshot.

Public starts snap to an eligible road. Routing respects pedestrian access tags, pedestrian-only directions, and restricted barriers; vehicle `oneway` tags do not apply to pedestrians. A private road within 10 metres may be used only to connect to and return from the public network. It does not verify permission to use that road.

Search for a location in the frontend, generate or regenerate a route, and download it as GPX. The frontend proxy sends `/api` requests to the backend on port `3000`; set `ROUTE_API_TARGET` to change the proxy target.

## Optional accounts

Accounts use self-hosted [Better Auth](https://www.better-auth.com/) with Bun SQLite. Set both variables before starting the backend:

```bash
export BETTER_AUTH_URL=http://localhost:5173
export BETTER_AUTH_SECRET="$(openssl rand -base64 32)"
```

Keep the secret stable across restarts and out of source control; changing it invalidates existing sessions and encrypted provider tokens. Use the public frontend HTTPS origin in production, without a trailing slash. The app must serve `/api/auth/*` unchanged to the backend and strip `/api` from the other API paths, as the development proxy does. Without these variables accounts are disabled and guest route generation remains available. A partially configured account service fails startup.

To enable Google sign-in, set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` and register `https://YOUR_ORIGIN/api/auth/google/callback/google` as the provider's redirect URI. To enable Apple, set `APPLE_CLIENT_ID` to the Service ID and `APPLE_CLIENT_SECRET` to the signed client-secret JWT, and register `https://YOUR_ORIGIN/api/auth/apple/callback/apple`. Replace `https://YOUR_ORIGIN` with the public origin; Apple requires a publicly reachable HTTPS domain and its client secret must be rotated before it expires. Missing provider credentials disable that provider. Never commit credentials or secrets.

The three methods have separate SQLite stores, even when email addresses match; accounts are not linked. `AUTH_DATABASE_DIR` selects their persistent directory (default `backend/data/auth` when run from the backend). Protect and back up this directory and its SQLite files. Better Auth migrates its own schema at startup. Run a single application instance against a local persistent volume. Authentication rate limits use the database and the direct socket IP; a reverse proxy must also enforce per-client rate limits at the edge because the backend sees the proxy's address. Do not expose the backend directly around the proxy.

Account-specific server routes must resolve the session with `AuthService.getPrincipal()` and use its opaque namespaced `userId`, never a client-supplied owner or an email address. When profile, picture and saved-route storage are integrated, wire their idempotent cleanup through `deleteUserData`. Cleanup failures abort account deletion and can be retried. Before enabling those features, implement shared cross-process exclusion around account mutations and deletion, revalidate the session under that guard, and keep it through deletion; otherwise concurrent writes can recreate data after cleanup. The present app does not yet include those feature stores or that guard.

## Notes

- The backend port is fixed at `3000`.
- Display OpenStreetMap attribution and identify the ODbL license in public deployments, as shown in the frontend.
