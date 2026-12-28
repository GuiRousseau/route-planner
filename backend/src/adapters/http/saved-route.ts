import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import type { SavedRouteRepository } from '../../application/ports/outbound/saved-route-repository.ts';

const coordinate = z.strictObject({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
});
const createRoute = z.strictObject({
  name: z.string().nullable(),
  notes: z.string(),
  startPoint: coordinate,
  distanceMeters: z.number().nonnegative(),
  targetDistanceMeters: z.number().positive(),
  waypoints: z.array(coordinate).min(2),
});
const updateRoute = z.strictObject({
  name: z.string().nullable().optional(),
  notes: z.string().optional(),
}).refine((value) => value.name !== undefined || value.notes !== undefined);

export function createSavedRouteRouter(
  repository: SavedRouteRepository,
  getUserId: (request: Request) => Promise<string | null>,
): Router {
  const router = Router();

  function authenticated(handler: (request: Request, response: Response, userId: string) => Promise<void>) {
    return async (request: Request, response: Response) => {
      try {
        const userId = await getUserId(request);
        if (!userId) {
          response.status(401).json({ error: 'Authentication required' });
          return;
        }
        await handler(request, response, userId);
      } catch (error) {
        console.error('Saved route request failed:', error);
        response.status(500).json({ error: 'Saved route request failed' });
      }
    };
  }

  router.post('/saved-routes', authenticated(async (request, response, userId) => {
    const parsed = createRoute.safeParse(request.body);
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid saved route' });
      return;
    }
    response.status(201).json(await repository.create(userId, parsed.data));
  }));

  router.get('/saved-routes', authenticated(async (request, response, userId) => {
    if (request.query.q !== undefined && typeof request.query.q !== 'string') {
      response.status(400).json({ error: 'Invalid search query' });
      return;
    }
    response.json(await repository.list(userId, request.query.q));
  }));

  router.get('/saved-routes/:id', authenticated(async (request, response, userId) => {
    const route = await repository.get(userId, request.params.id);
    if (!route) {
      response.status(404).json({ error: 'Saved route not found' });
      return;
    }
    response.json(route);
  }));

  router.patch('/saved-routes/:id', authenticated(async (request, response, userId) => {
    const parsed = updateRoute.safeParse(request.body);
    if (!parsed.success) {
      response.status(400).json({ error: 'Invalid saved route changes' });
      return;
    }
    const route = await repository.update(userId, request.params.id, parsed.data);
    if (!route) {
      response.status(404).json({ error: 'Saved route not found' });
      return;
    }
    response.json(route);
  }));

  router.delete('/saved-routes/:id', authenticated(async (request, response, userId) => {
    if (!await repository.delete(userId, request.params.id)) {
      response.status(404).json({ error: 'Saved route not found' });
      return;
    }
    response.status(204).end();
  }));

  return router;
}
