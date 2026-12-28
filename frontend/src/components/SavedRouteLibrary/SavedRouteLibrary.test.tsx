import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SavedRouteLibrary } from './SavedRouteLibrary';
import type { SavedRoute } from '../../../../lib/route-dto';

const savedRoute: SavedRoute = {
  id: 'route-123',
  name: 'River loop',
  notes: 'Start early',
  startPoint: { lat: 46.8, lon: -71.2 },
  distanceMeters: 5000,
  targetDistanceMeters: 5000,
  waypoints: [{ lat: 46.8, lon: -71.2 }, { lat: 46.81, lon: -71.21 }],
};

describe('SavedRouteLibrary', () => {
  beforeEach(() => {
    global.fetch = jest.fn();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('opens a saved route with its original geometry and starts a new route from its saved start point', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => [savedRoute],
    });
    const onOpenRoute = jest.fn();
    const onGenerateRoute = jest.fn();
    const user = userEvent.setup();
    render(<SavedRouteLibrary onOpenRoute={onOpenRoute} onGenerateRoute={onGenerateRoute} />);

    await user.click(await screen.findByRole('button', { name: 'Open route' }));
    await user.click(screen.getByRole('button', { name: 'Generate new route' }));

    expect(onOpenRoute).toHaveBeenCalledWith(savedRoute);
    expect(onGenerateRoute).toHaveBeenCalledWith(savedRoute.startPoint);
  });

  it('searches by the query supplied by the user', async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({ ok: true, json: async () => [savedRoute] })
      .mockResolvedValueOnce({ ok: true, json: async () => [] });
    const user = userEvent.setup();
    render(<SavedRouteLibrary onOpenRoute={jest.fn()} onGenerateRoute={jest.fn()} />);

    await user.type(await screen.findByRole('textbox', { name: 'Search saved routes' }), 'river');
    await user.click(screen.getByRole('button', { name: 'Search' }));

    await waitFor(() => expect(fetch).toHaveBeenLastCalledWith('/saved-routes?q=river'));
    expect(await screen.findByText('No saved routes match your search.')).toBeInTheDocument();
  });

  it('removes an edited route from the current results when it no longer matches', async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({ ok: true, json: async () => [savedRoute] })
      .mockResolvedValueOnce({ ok: true, json: async () => [savedRoute] })
      .mockResolvedValueOnce({ ok: true });
    const user = userEvent.setup();
    render(<SavedRouteLibrary onOpenRoute={jest.fn()} onGenerateRoute={jest.fn()} />);

    await user.type(await screen.findByRole('textbox', { name: 'Search saved routes' }), 'river');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    await user.clear(screen.getByRole('textbox', { name: 'Route name' }));
    await user.type(screen.getByRole('textbox', { name: 'Route name' }), 'Forest trail');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('No saved routes match your search.')).toBeInTheDocument();
  });

  it('updates a route name and notes without changing its identity', async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({ ok: true, json: async () => [savedRoute] })
      .mockResolvedValueOnce({ ok: true });
    const user = userEvent.setup();
    render(<SavedRouteLibrary onOpenRoute={jest.fn()} onGenerateRoute={jest.fn()} />);

    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    await user.clear(screen.getByRole('textbox', { name: 'Route name' }));
    await user.type(screen.getByRole('textbox', { name: 'Route name' }), 'New name');
    await user.clear(screen.getByRole('textbox', { name: 'Notes' }));
    await user.type(screen.getByRole('textbox', { name: 'Notes' }), 'Updated notes');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(fetch).toHaveBeenLastCalledWith('/saved-routes/route-123', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'New name', notes: 'Updated notes' }),
    }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText('New name')).toBeInTheDocument();
    expect(screen.getByText('Route ID: route-123')).toBeInTheDocument();
    expect(screen.getByText('Updated notes')).toBeInTheDocument();
  });

  it('keeps the edit form open and shows an error when updating fails', async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({ ok: true, json: async () => [savedRoute] })
      .mockResolvedValueOnce({ ok: false, status: 500 });
    const user = userEvent.setup();
    render(<SavedRouteLibrary onOpenRoute={jest.fn()} onGenerateRoute={jest.fn()} />);

    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to update saved route (HTTP 500). Please try again.'
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('requires confirmation before deleting a route and removes it after success', async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({ ok: true, json: async () => [savedRoute] })
      .mockResolvedValueOnce({ ok: true, status: 204 });
    const user = userEvent.setup();
    render(<SavedRouteLibrary onOpenRoute={jest.fn()} onGenerateRoute={jest.fn()} />);

    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    expect(screen.getByText('This permanently removes the saved route. The generated route on your map is not affected.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete route' }));

    await waitFor(() => expect(fetch).toHaveBeenLastCalledWith('/saved-routes/route-123', {
      method: 'DELETE',
    }));
    expect(await screen.findByText('You have no saved routes yet.')).toBeInTheDocument();
  });

  it('keeps a route in the list and shows an error when deletion fails', async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({ ok: true, json: async () => [savedRoute] })
      .mockResolvedValueOnce({ ok: false, status: 500 });
    const user = userEvent.setup();
    render(<SavedRouteLibrary onOpenRoute={jest.fn()} onGenerateRoute={jest.fn()} />);

    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Delete route' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to delete saved route (HTTP 500). Please try again.'
    );
    expect(screen.getByText('Route ID: route-123')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('shows an actionable sign-in message when the list request is unauthorized', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: false, status: 401 });
    render(<SavedRouteLibrary onOpenRoute={jest.fn()} onGenerateRoute={jest.fn()} />);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Sign in or register to load your saved routes.'
    );
  });
});
