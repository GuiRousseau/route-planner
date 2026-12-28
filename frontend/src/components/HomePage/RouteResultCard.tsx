import { useEffect, useRef, useState } from 'react';
import { Box, Button, Card, CardContent, CircularProgress, IconButton, Menu, MenuItem, Typography } from '@mui/material';
import DownloadIcon from '@mui/icons-material/Download';
import RefreshIcon from '@mui/icons-material/Refresh';
import BookmarkAddIcon from '@mui/icons-material/BookmarkAdd';
import { map, polyline, tileLayer, type LatLngTuple } from 'leaflet';
import type { RouteResponse } from '../../../../lib/route-dto';

interface RouteResultCardProps {
  route: RouteResponse;
  onRegenerateRoute: () => void;
  onSaveRoute: () => Promise<void>;
  onSaveError: () => void;
  onDownloadError: () => void;
  loading: boolean;
  saving: boolean;
}

export function RouteResultCard({
  route,
  onRegenerateRoute,
  onSaveRoute,
  onSaveError,
  onDownloadError,
  loading,
  saving,
}: RouteResultCardProps) {
  const mapElement = useRef<HTMLDivElement>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadMenuAnchor, setDownloadMenuAnchor] = useState<HTMLElement | null>(null);

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const response = await fetch('/api/download/gpx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ waypoints: route.waypoints }),
      });
      if (!response.ok) throw new Error('Failed to export route as GPX');

      const gpx = await response.blob();
      const downloadUrl = URL.createObjectURL(gpx);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = 'route.gpx';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 0);
    } catch {
      onDownloadError();
    } finally {
      setDownloading(false);
    }
  };

  const handleSave = async () => {
    setDownloadMenuAnchor(null);
    try {
      await onSaveRoute();
    } catch {
      onSaveError();
    }
  };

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
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
          <Typography variant="h5" component="h2">
            Planned Route
          </Typography>
          <IconButton
            aria-label="Download route"
            aria-haspopup="menu"
            aria-expanded={Boolean(downloadMenuAnchor)}
            title="Download route"
            disabled={loading || downloading || saving}
            onClick={(event) => setDownloadMenuAnchor(event.currentTarget)}
          >
            {downloading || saving ? <CircularProgress size={20} /> : <DownloadIcon />}
          </IconButton>
          <Menu
            anchorEl={downloadMenuAnchor}
            open={Boolean(downloadMenuAnchor)}
            onClose={() => setDownloadMenuAnchor(null)}
          >
            <MenuItem onClick={() => {
              setDownloadMenuAnchor(null);
              void handleDownload();
            }}>
              Download GPX
            </MenuItem>
            <MenuItem onClick={() => void handleSave()} disabled={saving}>
              <BookmarkAddIcon fontSize="small" sx={{ mr: 1 }} />
              Save route
            </MenuItem>
          </Menu>
        </Box>
        <Typography gutterBottom>
          Distance: {(route.distanceMeters / 1000).toFixed(2)} km
        </Typography>
        <div ref={mapElement} className="route-map" role="region" aria-label="Planned route map" />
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
