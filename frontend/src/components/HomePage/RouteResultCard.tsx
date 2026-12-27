import { useEffect, useRef } from 'react';
import { Button, Card, CardContent, CircularProgress, Typography } from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import { map, polyline, tileLayer, type LatLngTuple } from 'leaflet';
import type { RouteResponse } from '../../../../lib/route-dto';

interface RouteResultCardProps {
  route: RouteResponse;
  onRegenerateRoute: () => void;
  loading: boolean;
}

export function RouteResultCard({ route, onRegenerateRoute, loading }: RouteResultCardProps) {
  const mapElement = useRef<HTMLDivElement>(null);
  const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Route Planner" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Planned route</name><trkseg>${route.waypoints.map(({ lat, lon }) => `<trkpt lat="${lat}" lon="${lon}"></trkpt>`).join('')}</trkseg></trk></gpx>`;

  useEffect(() => {
    if (!mapElement.current) return;

    const routeMap = map(mapElement.current);
    tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
    }).addTo(routeMap);
    const coordinates: LatLngTuple[] = [];
    for (const { lat, lon } of route.waypoints) {
      const previous = coordinates[coordinates.length - 1]?.[1];
      const unwrapped = previous === undefined ? lon : lon + 360 * Math.round((previous - lon) / 360);
      coordinates.push([lat, unwrapped]);
    }
    const routeLine = polyline(coordinates, { color: '#1976d2', weight: 5 }).addTo(routeMap);
    routeMap.fitBounds(routeLine.getBounds(), { padding: [20, 20], maxZoom: 17 });

    return () => {
      routeMap.remove();
    };
  }, [route]);

  return (
    <Card sx={{ mt: 4 }} data-testid="route-result">
      <CardContent>
        <Typography variant="h5" component="h2" gutterBottom>
          Planned Route
        </Typography>
        <Typography gutterBottom>
          Distance: {(route.distanceMeters / 1000).toFixed(2)} km
        </Typography>
        <div ref={mapElement} className="route-map" role="region" aria-label="Planned route map" />
        <details>
          <summary>Route coordinates</summary>
          <ol aria-label="Route coordinates">
            {route.waypoints.map(({ lat, lon }, index) => (
              <li key={index}>Latitude {lat}, longitude {lon}</li>
            ))}
          </ol>
        </details>
        <Typography>
          <a href={`data:application/gpx+xml;charset=utf-8,${encodeURIComponent(gpx)}`} download="route.gpx">
            Download route as GPX for a navigation app
          </a>
        </Typography>
        <Button
          fullWidth
          variant="contained"
          color="success"
          size="large"
          disabled={loading}
          startIcon={loading ? <CircularProgress size={20} /> : <RefreshIcon />}
          sx={{ mt: 2 }}
          onClick={onRegenerateRoute}
        >
          {loading ? 'Generating Route...' : 'Regenerate Route'}
        </Button>
      </CardContent>
    </Card>
  );
}
