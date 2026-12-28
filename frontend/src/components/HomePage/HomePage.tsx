import { useState } from 'react';
import {
  Container,
  TextField,
  Button,
  Box,
  Alert,
  CircularProgress,
  Snackbar,
  Stack,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import type { RouteRequest, RouteResponse, SaveRouteRequest } from '../../../../lib/route-dto';
import { LocationResultCard } from './LocationResultCard';
import { RouteResultCard } from './RouteResultCard';

interface Location {
  lat: number;
  lon: number;
  display_name: string;
}

async function routeErrorMessage(response: Response): Promise<string> {
  let description = response.statusText || 'Unable to generate a route. Please try again.';
  try {
    const body: unknown = await response.json();
    if (
      typeof body === 'object' &&
      body !== null &&
      'error' in body &&
      typeof body.error === 'string' &&
      body.error.trim()
    ) {
      description = body.error.trim();
    }
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  return `Error ${response.status}: ${description}`;
}

export function HomePage() {
  const [address, setAddress] = useState('');
  const [location, setLocation] = useState<Location | null>(null);
  const [route, setRoute] = useState<RouteResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [generatingRoute, setGeneratingRoute] = useState(false);
  const [savingRoute, setSavingRoute] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [routeNotice, setRouteNotice] = useState<string | null>(null);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!address.trim() || generatingRoute) return;

    setLoading(true);
    setRoute(null);
    setLocation(null);
    setError(null);
    setRouteError(null);
    try {
      const response = await fetch(
        `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(address)}&format=json&limit=1`
      );
      const data = await response.json();
      if (data.length === 0) {
        setError('Location not found');
        setLocation(null);
      } else {
        setLocation({
          lat: parseFloat(data[0].lat),
          lon: parseFloat(data[0].lon),
          display_name: data[0].display_name,
        });
      }
    } catch (err) {
      setError('Failed to fetch location');
      setLocation(null);
    } finally {
      setLoading(false);
    }
  };

  const handleGenerateRoute = async () => {
    if (!location || loading || generatingRoute) return;

    setGeneratingRoute(true);
    setRouteError(null);
    try {
      const request: RouteRequest = {
        startPoint: {
          lat: location.lat,
          lon: location.lon,
        },
      };

      const response = await fetch('/api/route', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(request),
      });

      if (!response.ok) {
        throw new Error(await routeErrorMessage(response));
      }

      const result: RouteResponse = await response.json();
      if (
        !Number.isFinite(result.distanceMeters) ||
        !Array.isArray(result.waypoints) ||
        result.waypoints.length < 2 ||
        !result.waypoints.every(
          (point) =>
            point &&
            Number.isFinite(point.lat) &&
            Number.isFinite(point.lon) &&
            Math.abs(point.lat) <= 90 &&
            Math.abs(point.lon) <= 180
        )
      ) {
        throw new Error('Invalid route returned by the server');
      }
      setRoute(result);
    } catch (err) {
      setRouteError(err instanceof Error ? err.message : 'Failed to generate route');
    } finally {
      setGeneratingRoute(false);
    }
  };

  const handleSaveRoute = async () => {
    if (!route || !location || savingRoute) return;

    setSavingRoute(true);
    setRouteError(null);
    setRouteNotice(null);
    const request: SaveRouteRequest = {
      name: null,
      notes: '',
      startPoint: { lat: location.lat, lon: location.lon },
      distanceMeters: route.distanceMeters,
      targetDistanceMeters: route.targetDistanceMeters,
      waypoints: route.waypoints,
    };
    try {
      const response = await fetch('/saved-routes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      });
      if (response.status === 401) {
        setRouteError('Sign in or register to save this route. It will stay on the map so you can save it after signing in.');
        return;
      }
      if (!response.ok) {
        setRouteError(`Unable to save route (HTTP ${response.status}). Please try again.`);
        return;
      }
      setRouteNotice('Route saved to your library.');
    } catch {
      setRouteError('Unable to save route. Check your connection and try again.');
    } finally {
      setSavingRoute(false);
    }
  };

  return (
    <Container maxWidth="sm">
      <Box sx={{ py: 4 }}>
        <form onSubmit={handleSearch}>
          <Stack spacing={2}>
            <TextField
              fullWidth
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              label="Address or location"
              placeholder="Enter address or location..."
              data-testid="address-input"
              variant="outlined"
              disabled={loading || generatingRoute}
            />
            <Button
              fullWidth
              type="submit"
              variant="contained"
              color="primary"
              size="large"
              disabled={loading || generatingRoute}
              data-testid="search-button"
              startIcon={loading ? <CircularProgress size={20} /> : <SearchIcon />}
            >
              {loading ? 'Searching...' : 'Search Location'}
            </Button>
          </Stack>
        </form>

        {error && (
          <Alert severity="error" sx={{ mt: 2 }} data-testid="error-message">
            {error}
          </Alert>
        )}

        {route ? (
          <RouteResultCard
            route={route}
            onRegenerateRoute={handleGenerateRoute}
            onSaveRoute={handleSaveRoute}
            onSaveError={() => setRouteError('Unable to save route. Please try again.')}
            onDownloadError={() => setRouteError('Failed to download GPX. Please try again.')}
            loading={generatingRoute}
            saving={savingRoute}
          />
        ) : location && (
          <LocationResultCard
            lat={location.lat}
            lon={location.lon}
            displayName={location.display_name}
            onGenerateRoute={handleGenerateRoute}
            loading={generatingRoute}
          />
        )}

        <Snackbar
          open={routeError !== null}
          autoHideDuration={10000}
          disableWindowBlurListener
          onClose={(_event, reason) => {
            if (reason !== 'clickaway') setRouteError(null);
          }}
        >
          <Alert
            severity="error"
            data-testid="route-error-message"
            onClose={() => setRouteError(null)}
          >
            {routeError}
          </Alert>
        </Snackbar>
        <Snackbar
          open={routeNotice !== null}
          autoHideDuration={5000}
          onClose={() => setRouteNotice(null)}
        >
          <Alert severity="success" onClose={() => setRouteNotice(null)}>
            {routeNotice}
          </Alert>
        </Snackbar>
        <Box component="footer" sx={{ mt: 3, typography: 'caption' }}>
          Map data ©{' '}
          <a href="https://www.openstreetmap.org/copyright">
            OpenStreetMap contributors
          </a>
          . Data available under the{' '}
          <a href="https://opendatacommons.org/licenses/odbl/">
            Open Database License (ODbL)
          </a>
          .
        </Box>
      </Box>
    </Container>
  );
}

