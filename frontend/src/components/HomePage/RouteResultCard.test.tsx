import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { map, polyline, tileLayer } from 'leaflet';
import { RouteResultCard } from './RouteResultCard';

jest.mock('leaflet', () => {
  const routeMap = { fitBounds: jest.fn(), remove: jest.fn() };
  const line = { addTo: jest.fn().mockReturnThis(), getBounds: jest.fn(() => 'bounds') };
  return {
    map: jest.fn(() => routeMap),
    tileLayer: jest.fn(() => ({ addTo: jest.fn() })),
    polyline: jest.fn(() => line),
  };
});

it('keeps routes crossing the antimeridian local on the map', () => {
  render(<RouteResultCard
    route={{
      distanceMeters: 5000,
      targetDistanceMeters: 5000,
      waypoints: [{ lat: 0, lon: 179.98 }, { lat: 0, lon: -179.99 }, { lat: 0, lon: 179.98 }],
    }}
    onRegenerateRoute={jest.fn()}
    onSaveRoute={jest.fn(async () => {})}
    onSaveError={jest.fn()}
    onDownloadError={jest.fn()}
    loading={false}
    saving={false}
  />);
  const calls = jest.mocked(polyline).mock.calls;
  const coordinates = calls[calls.length - 1][0] as number[][];
  expect(Math.abs(coordinates[1][1] - coordinates[0][1])).toBeLessThan(1);
  expect(Math.abs(coordinates[2][1] - coordinates[1][1])).toBeLessThan(1);
});

it('downloads a backend GPX file without displaying route coordinates', async () => {
  const waypoints = [{ lat: 46.8, lon: -71.2 }, { lat: 46.81, lon: -71.21 }];
  render(<RouteResultCard
    route={{ distanceMeters: 5000, targetDistanceMeters: 5000, waypoints }}
    onRegenerateRoute={jest.fn()}
    onSaveRoute={jest.fn(async () => {})}
    onSaveError={jest.fn()}
    onDownloadError={jest.fn()}
    loading={false}
    saving={false}
  />);

  expect(screen.queryByText('Route coordinates')).not.toBeInTheDocument();
  const createObjectUrl = jest.fn(() => 'blob:route');
  const revokeObjectUrl = jest.fn();
  Object.defineProperty(URL, 'createObjectURL', { value: createObjectUrl, configurable: true });
  Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectUrl, configurable: true });
  global.fetch = jest.fn(async () => ({
    ok: true,
    blob: async () => new Blob([
      '<gpx><trk><trkseg><trkpt lat="46.81" lon="-71.21"></trkpt></trkseg></trk></gpx>',
    ], { type: 'application/gpx+xml' }),
  } as Response));
  const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

  const downloadButton = screen.getByRole('button', { name: 'Download route' });
  expect(downloadButton.parentElement).toBe(screen.getByRole('heading', { name: 'Planned Route' }).parentElement);
  fireEvent.click(downloadButton);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Download GPX' }));

  await waitFor(() => expect(revokeObjectUrl).toHaveBeenCalledWith('blob:route'));
  expect(fetch).toHaveBeenCalledWith('/api/download/gpx', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ waypoints }),
  });
  expect(createObjectUrl).toHaveBeenCalled();
  expect(revokeObjectUrl).toHaveBeenCalledWith('blob:route');
  expect(click).toHaveBeenCalled();
});

it('offers saving beside GPX download and passes the generated route to the save action', async () => {
  const route = { distanceMeters: 5000, targetDistanceMeters: 5000, waypoints: [{ lat: 46.8, lon: -71.2 }, { lat: 46.81, lon: -71.21 }] };
  const onSaveRoute = jest.fn(async () => {});
  render(
    <RouteResultCard
      route={route}
      onRegenerateRoute={jest.fn()}
      onSaveRoute={onSaveRoute}
      onSaveError={jest.fn()}
      onDownloadError={jest.fn()}
      loading={false}
      saving={false}
    />
  );

  fireEvent.click(screen.getByRole('button', { name: 'Download route' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Save route' }));

  await waitFor(() => expect(onSaveRoute).toHaveBeenCalledTimes(1));
});

it('draws the route in waypoint order, fits it on the map, and cleans up', () => {
  const route = {
    distanceMeters: 5000,
    targetDistanceMeters: 5000,
    waypoints: [{ lat: 46.8, lon: -71.2 }, { lat: 46.81, lon: -71.21 }, { lat: 46.8, lon: -71.2 }],
  };
  const { unmount } = render(
    <RouteResultCard
      route={route}
      onRegenerateRoute={jest.fn()}
      onSaveRoute={jest.fn(async () => {})}
      onSaveError={jest.fn()}
      onDownloadError={jest.fn()}
      loading={false}
      saving={false}
    />
  );
  const routeMap = jest.mocked(map).mock.results[0].value;

  expect(tileLayer).toHaveBeenCalledWith(
    'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    expect.objectContaining({ attribution: expect.stringContaining('OpenStreetMap') })
  );
  expect(polyline).toHaveBeenCalledWith(
    [[46.8, -71.2], [46.81, -71.21], [46.8, -71.2]],
    expect.any(Object)
  );
  expect(routeMap.fitBounds).toHaveBeenCalledWith('bounds', expect.any(Object));
  unmount();
  expect(routeMap.remove).toHaveBeenCalled();
});
