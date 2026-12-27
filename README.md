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

The backend build initializes a local OSM snapshot from Overpass if one is not already present or lacks node access tags. The data is not re-downloaded on subsequent builds. To refresh it explicitly, from the repository root run:

```bash
bun run --cwd backend import:osm
```

The server loads the snapshot and builds the routing graph before listening. Startup fails if the snapshot is missing, invalid, lacks node access tags, or has no runnable edges; import it first when running in development. Routing uses this graph until the server restarts, so restart after refreshing the snapshot.

`POST /route` targets a 5 km round trip and returns routes within 10% of that distance. Public starts snap to the nearest eligible road segment, and turnarounds can fall between stored OSM nodes. Routing honors pedestrian access restrictions, pedestrian-only one-way directions, and restricted node barriers; ordinary vehicle `oneway` tags do not constrain pedestrians. It prefers a different return path when that fits the distance limit, otherwise it may retrace the outbound path. If it cannot generate a route within the limit, it returns `422`.

When the start is within 10 metres of an eligible private road, routing can use that road only to reach the public network and return to the start; other private roads remain excluded. The start is snapped to the road, and proximity does not verify the runner's permission to use it.

Search for a location in the frontend and select **Generate Running Route** to view the generated route and distance on an OpenStreetMap map. The ordered route coordinates are available below the map, and the route can be downloaded as GPX for use in a compatible navigation app. Select **Regenerate Route** to request another route from the same location; the generator may return the same route. If generation fails, a notification shows the error for 10 seconds. The frontend's Vite development server and preview proxy `/api` requests to the backend on port 3000; set `ROUTE_API_TARGET` to override the proxy target.

The refresh command uses a bounding box covering the Quebec City region and writes `backend/data/osm/quebec-city.json` when run from the backend working directory. Configure `OSM_BBOX` as `south,west,north,east`, `MAP_DATA_FILE` as an absolute path or a path relative to the process working directory, and `OSM_OVERPASS_ENDPOINT` to use a different extraction area, storage location, or Overpass-compatible endpoint. The import is not run on server startup.

The snapshot retains every OSM way tagged `highway` in the selected area except motorways and unusable ways (`motorway`, `motorway_link`, `construction`, `proposed`, `raceway`)—paths and trails, sidewalk-tagged roads, `trunk` roads (some are walkable; routing should check their `foot` tag), and roads with no pedestrian-access tags—along with its OSM ID, ordered node IDs, coordinates, and all tags (including `foot`, `access`, `sidewalk`, and `surface`). It also stores node access and barrier tags used by routing. The importer does not otherwise filter ways by assumed pedestrian suitability: routing applies access rules and leaves unknown access eligible. The generated `backend/data/` folder is gitignored. Backend code can read the stored snapshot through the `OsmNetworkRepository` port; `GET /map-data` provides the same snapshot over HTTP after import. A missing snapshot returns `404`. The repository currently uses atomic local JSON-file replacement, and can be replaced without changing the use cases.

The default bounding box is an approximate regional rectangle, not a municipal boundary. Use `OSM_BBOX` to adjust the coverage; include a buffer around the area where routes will be generated. OSM tags can be incomplete, so an absent access tag must not automatically be interpreted as either permission or prohibition. Public Overpass instances are shared services; avoid frequent or large repeated imports. For public use, display OpenStreetMap attribution and identify the ODbL license as shown in the frontend.

## Notes

- The backend port is fixed at `3000` (`backend/src/server.ts`); no environment variables are required.
- For production hosting, configure the web server to proxy `/api` to the backend, removing the `/api` prefix.
