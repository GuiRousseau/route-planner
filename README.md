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

## Saved-route integration (not yet enabled)

The backend includes a SQLite saved-route repository and HTTP router, but they are not mounted in the application until account authentication and deletion are integrated. They do not automatically save generated routes.

The repository takes a SQLite file path; create its parent directory before opening it, keep the file on persistent storage, restrict access to the application account, and back it up with a SQLite-compatible backup process. Account-deletion procedures must also account for retained backups. Each instance must use the same persistent database to share routes. The repository creates its table and index on first open and should be closed on shutdown.

The planned authenticated API is:

- `POST /saved-routes`: create a route from `{ name: string | null, notes: string, startPoint, distanceMeters, targetDistanceMeters, waypoints }`; returns the route with a unique `id`.
- `GET /saved-routes?q=...`: list the current user's routes, optionally searching name, ID, or notes.
- `GET /saved-routes/:id`: retrieve a route.
- `PATCH /saved-routes/:id`: update `name` and/or `notes`; route geometry and distance remain unchanged.
- `DELETE /saved-routes/:id`: delete a route.

Coordinates use `{ lat, lon }`, and waypoints require at least two coordinates. The router's identity resolver must obtain the opaque owner ID only from a validated server session, never from client input. The account deletion flow must call `deleteByUserId` and prevent concurrent writes for that account through the entire cleanup and deletion operation. Until that shared synchronization and session revalidation exist, the router must not be enabled.

## Notes

- The backend port is fixed at `3000`.
- Display OpenStreetMap attribution and identify the ODbL license in public deployments, as shown in the frontend.
