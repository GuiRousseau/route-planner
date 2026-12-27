import { fireEvent, render, screen, within } from '@testing-library/react';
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
    loading={false}
  />);
  const calls = jest.mocked(polyline).mock.calls;
  const coordinates = calls[calls.length - 1][0] as number[][];
  expect(Math.abs(coordinates[1][1] - coordinates[0][1])).toBeLessThan(1);
  expect(Math.abs(coordinates[2][1] - coordinates[1][1])).toBeLessThan(1);
});

it('provides the route coordinates and a GPX download', () => {
  const waypoints = [{ lat: 46.8, lon: -71.2 }, { lat: 46.81, lon: -71.21 }];
  render(<RouteResultCard
    route={{ distanceMeters: 5000, targetDistanceMeters: 5000, waypoints }}
    onRegenerateRoute={jest.fn()}
    loading={false}
  />);

  fireEvent.click(screen.getByText('Route coordinates'));
  const list = screen.getByRole('list', { name: 'Route coordinates' });
  expect(within(list).getAllByRole('listitem')).toHaveLength(2);
  expect(list).toHaveTextContent('Latitude 46.8, longitude -71.2');
  const download = screen.getByRole('link', { name: /download route as gpx/i });
  expect(download).toHaveAttribute('download', 'route.gpx');
  expect(decodeURIComponent(download.getAttribute('href')!)).toContain(
    '<trkpt lat="46.81" lon="-71.21"></trkpt>'
  );
});

it('draws the route in waypoint order, fits it on the map, and cleans up', () => {
  const route = {
    distanceMeters: 5000,
    targetDistanceMeters: 5000,
    waypoints: [{ lat: 46.8, lon: -71.2 }, { lat: 46.81, lon: -71.21 }, { lat: 46.8, lon: -71.2 }],
  };
  const { unmount } = render(
    <RouteResultCard route={route} onRegenerateRoute={jest.fn()} loading={false} />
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
