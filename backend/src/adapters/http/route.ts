import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import type { RouteRequest } from '../../../../lib/route-dto.ts';
import type { GpxRequest } from '../../../../lib/route-dto.ts';
import {
  type RouteGenerator,
  RouteNetworkNotAvailableError,
  RouteNotFoundError,
} from '../../application/ports/inbound/route-generator.ts';

const routeRequestSchema: z.ZodType<RouteRequest> = z.object({
  startPoint: z.object({
    lat: z.number().min(-90).max(90),
    lon: z.number().min(-180).max(180),
  }),
});

const gpxRequestSchema: z.ZodType<GpxRequest> = z.object({
  waypoints: z.array(z.object({
    lat: z.number().min(-90).max(90),
    lon: z.number().min(-180).max(180),
  })).min(2),
});

export function createRouteRouter(generateRoute: RouteGenerator): Router {
  const router = Router();

  router.post('/route', async (request: Request, response: Response) => {
    const parsed = routeRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      response.status(400).json({
        error: 'Request body must contain a startPoint with numeric lat and lon',
      });
      return;
    }

    try {
      response.status(200).json(await generateRoute.execute(parsed.data.startPoint));
    } catch (error) {
      if (error instanceof RouteNetworkNotAvailableError) {
        response.status(404).json({ error: error.message });
      } else if (error instanceof RouteNotFoundError) {
        response.status(422).json({ error: error.message });
      } else {
        console.error('Failed to generate route:', error);
        response.status(500).json({ error: 'Failed to generate route' });
      }
    }
  });

  router.post('/download/gpx', (request: Request, response: Response) => {
    const parsed = gpxRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      response.status(400).json({
        error: 'Request body must contain at least two waypoints with numeric lat and lon',
      });
      return;
    }

    const trackPoints = parsed.data.waypoints
      .map(({ lat, lon }) => `<trkpt lat="${lat}" lon="${lon}"></trkpt>`)
      .join('');
    const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Route Planner" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>Planned route</name>
    <trkseg>${trackPoints}</trkseg>
  </trk>
</gpx>`;

    response
      .status(200)
      .set('Content-Type', 'application/gpx+xml; charset=utf-8')
      .set('Content-Disposition', 'attachment; filename="route.gpx"')
      .send(gpx);
  });

  return router;
}
