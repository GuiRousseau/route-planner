import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardActions,
  CardContent,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import type {
  RouteResponse,
  RouteStartPoint,
  SavedRoute,
  UpdateSavedRouteRequest,
} from '../../../../lib/route-dto';

interface SavedRouteLibraryProps {
  onOpenRoute: (route: RouteResponse) => void;
  onGenerateRoute: (startPoint: RouteStartPoint) => void;
}

function isCoordinate(value: unknown): value is { lat: number; lon: number } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'lat' in value &&
    'lon' in value &&
    typeof value.lat === 'number' &&
    Number.isFinite(value.lat) &&
    Math.abs(value.lat) <= 90 &&
    typeof value.lon === 'number' &&
    Number.isFinite(value.lon) &&
    Math.abs(value.lon) <= 180
  );
}

function isSavedRoute(value: unknown): value is SavedRoute {
  if (typeof value !== 'object' || value === null || !('waypoints' in value)) return false;

  return (
    'id' in value &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    'name' in value &&
    (typeof value.name === 'string' || value.name === null) &&
    'notes' in value &&
    typeof value.notes === 'string' &&
    'startPoint' in value &&
    isCoordinate(value.startPoint) &&
    'distanceMeters' in value &&
    typeof value.distanceMeters === 'number' &&
    Number.isFinite(value.distanceMeters) &&
    'targetDistanceMeters' in value &&
    typeof value.targetDistanceMeters === 'number' &&
    Number.isFinite(value.targetDistanceMeters) &&
    Array.isArray(value.waypoints) &&
    value.waypoints.length >= 2 &&
    value.waypoints.every(isCoordinate)
  );
}

function getFailureMessage(operation: string, status: number): string {
  if (status === 401) return `Sign in or register to ${operation} your saved routes.`;
  if (status === 404) return 'This saved route is no longer available. Refresh the list and try again.';
  return `Unable to ${operation} saved route${operation === 'load' ? 's' : ''} (HTTP ${status}). Please try again.`;
}

export function SavedRouteLibrary({ onOpenRoute, onGenerateRoute }: SavedRouteLibraryProps) {
  const [routes, setRoutes] = useState<SavedRoute[]>([]);
  const [query, setQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyRouteId, setBusyRouteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingRoute, setEditingRoute] = useState<SavedRoute | null>(null);
  const [deletingRoute, setDeletingRoute] = useState<SavedRoute | null>(null);
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');

  const loadRoutes = useCallback(async (searchQuery: string) => {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const suffix = searchQuery ? `?q=${encodeURIComponent(searchQuery)}` : '';
      const response = await fetch(`/saved-routes${suffix}`);
      if (!response.ok) {
        setError(getFailureMessage('load', response.status));
        return;
      }
      const result: unknown = await response.json();
      if (!Array.isArray(result) || !result.every(isSavedRoute)) {
        throw new Error('The saved-route list returned invalid data.');
      }
      setRoutes(result);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load saved routes. Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRoutes('');
  }, [loadRoutes]);

  const handleSearch = (event: React.FormEvent) => {
    event.preventDefault();
    const searchQuery = query.trim();
    setAppliedQuery(searchQuery);
    void loadRoutes(searchQuery);
  };

  const handleEditOpen = (route: SavedRoute) => {
    setError(null);
    setNotice(null);
    setEditingRoute(route);
    setName(route.name ?? '');
    setNotes(route.notes);
  };

  const handleDeleteOpen = (route: SavedRoute) => {
    setError(null);
    setNotice(null);
    setDeletingRoute(route);
  };

  const handleUpdate = async () => {
    if (!editingRoute) return;
    setBusyRouteId(editingRoute.id);
    setError(null);
    setNotice(null);
    const update: UpdateSavedRouteRequest = { name: name.trim() || null, notes };
    try {
      const response = await fetch(`/saved-routes/${encodeURIComponent(editingRoute.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(update),
      });
      if (!response.ok) {
        setError(getFailureMessage('update', response.status));
        return;
      }
      setRoutes((current) => current.map((route) =>
        route.id === editingRoute.id ? { ...route, ...update } : route
      ).filter((route) => {
        if (!appliedQuery) return true;
        const search = appliedQuery.toLowerCase();
        return [route.id, route.name ?? '', route.notes]
          .some((value) => value.toLowerCase().includes(search));
      }));
      setEditingRoute(null);
      setNotice('Saved route updated.');
    } catch {
      setError('Unable to update saved route. Check your connection and try again.');
    } finally {
      setBusyRouteId(null);
    }
  };

  const handleDelete = async () => {
    if (!deletingRoute) return;
    setBusyRouteId(deletingRoute.id);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/saved-routes/${encodeURIComponent(deletingRoute.id)}`, {
        method: 'DELETE',
      });
      if (!response.ok) {
        setError(getFailureMessage('delete', response.status));
        return;
      }
      setRoutes((current) => current.filter((route) => route.id !== deletingRoute.id));
      setDeletingRoute(null);
      setNotice('Saved route deleted.');
    } catch {
      setError('Unable to delete saved route. Check your connection and try again.');
    } finally {
      setBusyRouteId(null);
    }
  };

  const actionsDisabled = loading || busyRouteId !== null;

  return (
    <Box component="section" aria-labelledby="saved-routes-heading">
      <Typography id="saved-routes-heading" component="h2" variant="h5" sx={{ mb: 2 }}>
        Saved routes
      </Typography>

      <Box component="form" onSubmit={handleSearch} sx={{ mb: 2 }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          <TextField
            fullWidth
            label="Search saved routes"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by name, route ID, or notes"
          />
          <Button type="submit" variant="contained" disabled={loading}>
            Search
          </Button>
        </Stack>
      </Box>

      {error && editingRoute === null && deletingRoute === null && (
        <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>
      )}
      {notice && <Alert severity="success" sx={{ mb: 2 }}>{notice}</Alert>}
      {loading && <Typography role="status">Loading saved routes...</Typography>}
      {!loading && routes.length === 0 && (
        <Typography>
          {appliedQuery ? 'No saved routes match your search.' : 'You have no saved routes yet.'}
        </Typography>
      )}

      <Stack spacing={2}>
        {routes.map((route) => (
          <Card key={route.id} variant="outlined">
            <CardContent>
              <Typography variant="h6" component="h3">
                {route.name?.trim() || route.id}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Route ID: {route.id}
              </Typography>
              <Typography>Distance: {(route.distanceMeters / 1000).toFixed(2)} km</Typography>
              {route.notes && <Typography sx={{ whiteSpace: 'pre-wrap' }}>{route.notes}</Typography>}
            </CardContent>
            <CardActions>
              <Button onClick={() => onOpenRoute(route)} disabled={actionsDisabled}>Open route</Button>
              <Button onClick={() => onGenerateRoute(route.startPoint)} disabled={actionsDisabled}>
                Generate new route
              </Button>
              <Button onClick={() => handleEditOpen(route)} disabled={actionsDisabled}>Edit</Button>
              <Button color="error" onClick={() => handleDeleteOpen(route)} disabled={actionsDisabled}>
                Delete
              </Button>
            </CardActions>
          </Card>
        ))}
      </Stack>

      <Dialog open={editingRoute !== null} onClose={() => setEditingRoute(null)} fullWidth maxWidth="sm">
        <DialogTitle>Edit saved route</DialogTitle>
        <DialogContent>
          {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
          <Stack spacing={2} sx={{ pt: 1 }}>
            <TextField label="Route name" value={name} onChange={(event) => setName(event.target.value)} />
            <TextField
              label="Notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              multiline
              minRows={3}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditingRoute(null)} disabled={busyRouteId !== null}>Cancel</Button>
          <Button onClick={() => void handleUpdate()} disabled={busyRouteId !== null}>Save changes</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={deletingRoute !== null} onClose={() => setDeletingRoute(null)}>
        <DialogTitle>Delete saved route?</DialogTitle>
        <DialogContent>
          This permanently removes the saved route. The generated route on your map is not affected.
          {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeletingRoute(null)} disabled={busyRouteId !== null}>Cancel</Button>
          <Button color="error" onClick={() => void handleDelete()} disabled={busyRouteId !== null}>
            Delete route
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
