import express from 'express';
import { createHealthCheckRouter } from '../adapters/http/health-check-route.ts';
import { createMapDataRouter } from '../adapters/http/map-data-route.ts';
import { createRouteRouter } from '../adapters/http/route.ts';
import { CheckHealth } from '../application/use-cases/check-health.ts';
import { OsmRouteGenerator } from '../adapters/outbound/osm-route-generator.ts';
import { GetOsmNetwork } from '../application/use-cases/get-osm-network.ts';
import type { OsmNetworkRepository } from '../application/ports/outbound/osm-network-repository.ts';
import { FileOsmNetworkRepository } from '../adapters/outbound/file-osm-network-repository.ts';
import { loadOsmConfig } from './osm-config.ts';
import { fromNodeHeaders, toNodeHandler } from 'better-auth/node';
import type { AuthService } from './auth.ts';

export async function createApp(
  osmNetworkRepository: OsmNetworkRepository = new FileOsmNetworkRepository(
    loadOsmConfig().mapDataFile
  ),
  auth?: AuthService,
) {
  const routeGenerator = await OsmRouteGenerator.create(osmNetworkRepository);
  const app = express();
  const healthCheck = new CheckHealth();

  if (auth) {
    for (const method of ['password', 'google', 'apple'] as const) {
      const handler = toNodeHandler(auth[method]);
      app.all(`/api/auth/${method}/*`, (request, response) => {
        request.headers['x-route-planner-client-ip'] = request.socket.remoteAddress ?? '';
        return handler(request, response);
      });
    }
    app.get('/account/session', async (request, response, next) => {
      try {
        response.set('Cache-Control', 'no-store').json(await auth.getPrincipal(fromNodeHeaders(request.headers)));
      } catch (error) {
        next(error);
      }
    });
  }

  app.use(express.json());
  app.use(createHealthCheckRouter(healthCheck));
  app.use(createMapDataRouter(new GetOsmNetwork(osmNetworkRepository)));
  app.use(createRouteRouter(routeGenerator));

  return app;
}
