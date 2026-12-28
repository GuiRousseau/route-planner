import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HomePage } from './HomePage';

jest.mock('leaflet', () => {
  const routeMap = { fitBounds: jest.fn(), remove: jest.fn() };
  const layer = { addTo: jest.fn().mockReturnThis(), getBounds: jest.fn() };
  return {
    map: jest.fn(() => routeMap),
    tileLayer: jest.fn(() => layer),
    polyline: jest.fn(() => layer),
  };
});

const routeResponse = {
  distanceMeters: 4950,
  targetDistanceMeters: 5000,
  waypoints: [
    { lat: 40.7128, lon: -74.006 },
    { lat: 40.72, lon: -74.01 },
    { lat: 40.7128, lon: -74.006 },
  ],
};

describe('HomePage', () => {
  beforeEach(() => {
    global.fetch = jest.fn();
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
  });

  it('renders the home page with input and search button', () => {
    render(<HomePage />);

    expect(screen.getByTestId('address-input')).toBeInTheDocument();
    expect(screen.getByTestId('search-button')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'OpenStreetMap contributors' })
    ).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright');
    expect(
      screen.getByRole('link', { name: 'Open Database License (ODbL)' })
    ).toHaveAttribute('href', 'https://opendatacommons.org/licenses/odbl/');
  });

  it('updates input value when user types', async () => {
    const user = userEvent.setup();
    render(<HomePage />);
    const input = screen.getByTestId('address-input').querySelector('input') as HTMLInputElement;
    await user.type(input, 'New York');
    expect(input.value).toBe('New York');
  });

  it('displays location result when API returns data', async () => {
    const mockResponse = [
      {
        lat: '40.7128',
        lon: '-74.0060',
        display_name: 'New York, United States',
      },
    ];
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      json: async () => mockResponse,
    });

    const user = userEvent.setup();
    render(<HomePage />);
    const input = screen.getByTestId('address-input').querySelector('input') as HTMLInputElement;
    const button = screen.getByTestId('search-button');

    await user.type(input, 'New York');
    fireEvent.click(button);

    await waitFor(() => {
      expect(screen.getByTestId('location-result')).toBeInTheDocument();
      expect(screen.getByText('New York, United States')).toBeInTheDocument();
    });
  });

  it('displays generate route button when location found', async () => {
    const mockResponse = [
      {
        lat: '40.7128',
        lon: '-74.0060',
        display_name: 'New York, United States',
      },
    ];
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      json: async () => mockResponse,
    });

    const user = userEvent.setup();
    render(<HomePage />);
    const input = screen.getByTestId('address-input').querySelector('input') as HTMLInputElement;
    const searchButton = screen.getByTestId('search-button');

    await user.type(input, 'New York');
    fireEvent.click(searchButton);

    await waitFor(() => {
      expect(screen.getByTestId('generate-route-button')).toBeInTheDocument();
    });
  });

  it('calls /api/route with location data when generate route clicked', async () => {
    const mockLocationResponse = [
      {
        lat: '40.7128',
        lon: '-74.0060',
        display_name: 'New York, United States',
      },
    ];
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({
        json: async () => mockLocationResponse,
      })
      .mockResolvedValueOnce({
        ok: true,
        statusText: 'OK',
        json: async () => routeResponse,
      });

    const user = userEvent.setup();
    render(<HomePage />);
    const input = screen.getByTestId('address-input').querySelector('input') as HTMLInputElement;
    const searchButton = screen.getByTestId('search-button');

    await user.type(input, 'New York');
    fireEvent.click(searchButton);

    await waitFor(() => {
      expect(screen.getByTestId('generate-route-button')).toBeInTheDocument();
    });

    const generateButton = screen.getByTestId('generate-route-button');
    fireEvent.click(generateButton);

    await waitFor(() => {
      expect(global.fetch).toHaveBeenLastCalledWith(
        '/api/route',
        expect.objectContaining({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            startPoint: {
              lat: 40.7128,
              lon: -74.006,
            },
          }),
        })
      );
    });
    expect(await screen.findByRole('region', { name: 'Planned route map' })).toBeInTheDocument();
    expect(screen.getByText('Distance: 4.95 km')).toBeInTheDocument();
    expect(screen.queryByTestId('location-result')).not.toBeInTheDocument();
  });

  it('clears the displayed route when searching for a new location', async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({
        json: async () => [{ lat: '40.7128', lon: '-74.006', display_name: 'New York' }],
      })
      .mockResolvedValueOnce({ ok: true, json: async () => routeResponse })
      .mockResolvedValueOnce({
        json: async () => [{ lat: '46.8', lon: '-71.2', display_name: 'Quebec' }],
      });

    const user = userEvent.setup();
    render(<HomePage />);
    const input = screen.getByRole('textbox', { name: 'Address or location' });
    await user.type(input, 'New York');
    await user.click(screen.getByRole('button', { name: 'Search Location' }));
    await user.click(await screen.findByRole('button', { name: 'Generate Running Route' }));
    expect(await screen.findByTestId('route-result')).toBeInTheDocument();

    await user.clear(input);
    await user.type(input, 'Quebec');
    await user.click(screen.getByRole('button', { name: 'Search Location' }));
    expect(await screen.findByText('Quebec')).toBeInTheDocument();
    expect(screen.queryByTestId('route-result')).not.toBeInTheDocument();
  });

  it('regenerates a route from the same location and displays the new result', async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({
        json: async () => [{ lat: '40.7128', lon: '-74.006', display_name: 'New York' }],
      })
      .mockResolvedValueOnce({ ok: true, json: async () => routeResponse })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ...routeResponse, distanceMeters: 5100 }),
      });

    const user = userEvent.setup();
    render(<HomePage />);
    await user.type(screen.getByRole('textbox', { name: 'Address or location' }), 'New York');
    await user.click(screen.getByRole('button', { name: 'Search Location' }));
    await user.click(await screen.findByRole('button', { name: 'Generate Running Route' }));
    await user.click(await screen.findByRole('button', { name: 'Regenerate Route' }));

    expect(await screen.findByText('Distance: 5.10 km')).toBeInTheDocument();
    expect(global.fetch).toHaveBeenLastCalledWith(
      '/api/route',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ startPoint: { lat: 40.7128, lon: -74.006 } }),
      })
    );
  });

  it('keeps the previous route and allows retry when regeneration fails', async () => {
    let rejectRoute: (error: Error) => void = () => {};
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({
        json: async () => [{ lat: '40.7128', lon: '-74.006', display_name: 'New York' }],
      })
      .mockResolvedValueOnce({ ok: true, json: async () => routeResponse })
      .mockImplementationOnce(() => new Promise((_resolve, reject) => {
        rejectRoute = reject;
      }));

    const user = userEvent.setup();
    render(<HomePage />);
    await user.type(screen.getByRole('textbox', { name: 'Address or location' }), 'New York');
    await user.click(screen.getByRole('button', { name: 'Search Location' }));
    await user.click(await screen.findByRole('button', { name: 'Generate Running Route' }));
    await user.click(await screen.findByRole('button', { name: 'Regenerate Route' }));

    expect(screen.getByRole('button', { name: 'Generating Route...' })).toBeDisabled();
    expect(screen.getByText('Distance: 4.95 km')).toBeInTheDocument();
    rejectRoute(new Error('Network error'));
    expect(await screen.findByText('Network error')).toBeInTheDocument();
    expect(screen.getByText('Distance: 4.95 km')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Regenerate Route' })).toBeEnabled();
  });

  it.each(['network', 'http'])('shows a notification and allows retry after a %s download failure', async (failure) => {
    const fetchMock = global.fetch as jest.Mock;
    fetchMock
      .mockResolvedValueOnce({
        json: async () => [{ lat: '40.7128', lon: '-74.006', display_name: 'New York' }],
      })
      .mockResolvedValueOnce({ ok: true, json: async () => routeResponse });
    if (failure === 'network') {
      fetchMock.mockRejectedValueOnce(new Error('Network error'));
    } else {
      fetchMock.mockResolvedValueOnce({ ok: false, status: 500 });
    }

    const user = userEvent.setup();
    render(<HomePage />);
    await user.type(screen.getByRole('textbox', { name: 'Address or location' }), 'New York');
    await user.click(screen.getByRole('button', { name: 'Search Location' }));
    await user.click(await screen.findByRole('button', { name: 'Generate Running Route' }));
    await user.click(await screen.findByRole('button', { name: 'Download route' }));
    await user.click(screen.getByRole('menuitem', { name: 'Download GPX' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to download GPX. Please try again.');
    expect(screen.getByRole('button', { name: 'Download route' })).toBeEnabled();
    expect(screen.getByText('Distance: 4.95 km')).toBeInTheDocument();
  });

  it('saves the generated route without changing its geometry or distance', async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({
        json: async () => [{ lat: '40.7128', lon: '-74.006', display_name: 'New York' }],
      })
      .mockResolvedValueOnce({ ok: true, json: async () => routeResponse })
      .mockResolvedValueOnce({ ok: true, status: 201 });

    const user = userEvent.setup();
    render(<HomePage />);
    await user.type(screen.getByRole('textbox', { name: 'Address or location' }), 'New York');
    await user.click(screen.getByRole('button', { name: 'Search Location' }));
    await user.click(await screen.findByRole('button', { name: 'Generate Running Route' }));
    await user.click(screen.getByRole('button', { name: 'Download route' }));
    await user.click(screen.getByRole('menuitem', { name: 'Save route' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Route saved to your library.');
    expect(global.fetch).toHaveBeenLastCalledWith('/saved-routes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: null,
        notes: '',
        startPoint: { lat: 40.7128, lon: -74.006 },
        distanceMeters: routeResponse.distanceMeters,
        targetDistanceMeters: routeResponse.targetDistanceMeters,
        waypoints: routeResponse.waypoints,
      }),
    });
    expect(screen.getByText('Distance: 4.95 km')).toBeInTheDocument();
  });

  it('asks guests to sign in to save while keeping the generated route on the map', async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({
        json: async () => [{ lat: '40.7128', lon: '-74.006', display_name: 'New York' }],
      })
      .mockResolvedValueOnce({ ok: true, json: async () => routeResponse })
      .mockResolvedValueOnce({ ok: false, status: 401 });

    const user = userEvent.setup();
    render(<HomePage />);
    await user.type(screen.getByRole('textbox', { name: 'Address or location' }), 'New York');
    await user.click(screen.getByRole('button', { name: 'Search Location' }));
    await user.click(await screen.findByRole('button', { name: 'Generate Running Route' }));
    await user.click(screen.getByRole('button', { name: 'Download route' }));
    await user.click(screen.getByRole('menuitem', { name: 'Save route' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Sign in or register to save this route. It will stay on the map so you can save it after signing in.'
    );
    expect(screen.getByText('Distance: 4.95 km')).toBeInTheDocument();
  });

  it.each(['network', 'http'])('shows a save error and keeps the route after a %s failure', async (failure) => {
    const fetchMock = global.fetch as jest.Mock;
    fetchMock
      .mockResolvedValueOnce({
        json: async () => [{ lat: '40.7128', lon: '-74.006', display_name: 'New York' }],
      })
      .mockResolvedValueOnce({ ok: true, json: async () => routeResponse });
    if (failure === 'network') {
      fetchMock.mockRejectedValueOnce(new Error('Network error'));
    } else {
      fetchMock.mockResolvedValueOnce({ ok: false, status: 500 });
    }

    const user = userEvent.setup();
    render(<HomePage />);
    await user.type(screen.getByRole('textbox', { name: 'Address or location' }), 'New York');
    await user.click(screen.getByRole('button', { name: 'Search Location' }));
    await user.click(await screen.findByRole('button', { name: 'Generate Running Route' }));
    await user.click(screen.getByRole('button', { name: 'Download route' }));
    await user.click(screen.getByRole('menuitem', { name: 'Save route' }));

    const expected = failure === 'network'
      ? 'Unable to save route. Check your connection and try again.'
      : 'Unable to save route (HTTP 500). Please try again.';
    expect(await screen.findByRole('alert')).toHaveTextContent(expected);
    expect(screen.getByText('Distance: 4.95 km')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download route' })).toBeEnabled();
  });

  it('shows an error and keeps the location when the route has no waypoints', async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({
        json: async () => [{ lat: '40.7128', lon: '-74.006', display_name: 'New York' }],
      })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ...routeResponse, waypoints: [] }) });

    const user = userEvent.setup();
    render(<HomePage />);
    await user.type(screen.getByRole('textbox', { name: 'Address or location' }), 'New York');
    await user.click(screen.getByRole('button', { name: 'Search Location' }));
    await user.click(await screen.findByRole('button', { name: 'Generate Running Route' }));

    expect(await screen.findByText('Invalid route returned by the server')).toBeInTheDocument();
    expect(screen.getByTestId('location-result')).toBeInTheDocument();
    expect(screen.queryByTestId('route-result')).not.toBeInTheDocument();
  });

  it('displays error when route generation fails', async () => {
    const mockLocationResponse = [
      {
        lat: '40.7128',
        lon: '-74.0060',
        display_name: 'New York, United States',
      },
    ];

    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({
        json: async () => mockLocationResponse,
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
        json: async () => { throw new SyntaxError('Invalid JSON'); },
      });

    const user = userEvent.setup();
    render(<HomePage />);
    const input = screen.getByTestId('address-input').querySelector('input') as HTMLInputElement;
    const searchButton = screen.getByTestId('search-button');

    await user.type(input, 'New York');
    fireEvent.click(searchButton);

    await waitFor(() => {
      expect(screen.getByTestId('generate-route-button')).toBeInTheDocument();
    });

    const generateButton = screen.getByTestId('generate-route-button');
    fireEvent.click(generateButton);

    await waitFor(() => {
      expect(screen.getByTestId('route-error-message')).toHaveTextContent('Error 500: Internal Server Error');
    });
  });

  it.each([
    [404, 'Routing data is not available.'],
    [422, 'No runnable path was found near the starting location. Try another location.'],
  ])('shows the backend description and HTTP code for a %i response', async (status, error) => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({
        json: async () => [{ lat: '40.7128', lon: '-74.006', display_name: 'New York' }],
      })
      .mockResolvedValueOnce({
        ok: false,
        status,
        statusText: 'Request failed',
        json: async () => ({ error }),
      });

    const user = userEvent.setup();
    render(<HomePage />);
    await user.type(screen.getByRole('textbox', { name: 'Address or location' }), 'New York');
    await user.click(screen.getByRole('button', { name: 'Search Location' }));
    await user.click(await screen.findByRole('button', { name: 'Generate Running Route' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(`Error ${status}: ${error}`);
  });

  it('uses a generic message when an error response has no description or status text', async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({
        json: async () => [{ lat: '40.7128', lon: '-74.006', display_name: 'New York' }],
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        statusText: '',
        json: async () => ({ error: ' ' }),
      });

    const user = userEvent.setup();
    render(<HomePage />);
    await user.type(screen.getByRole('textbox', { name: 'Address or location' }), 'New York');
    await user.click(screen.getByRole('button', { name: 'Search Location' }));
    await user.click(await screen.findByRole('button', { name: 'Generate Running Route' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Error 503: Unable to generate a route. Please try again.'
    );
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('alert')).not.toHaveTextContent('Error 503');
  });

  it('dismisses the route error toast after ten seconds', async () => {
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({
        json: async () => [{ lat: '40.7128', lon: '-74.006', display_name: 'New York' }],
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 422,
        statusText: 'Unprocessable Entity',
        json: async () => ({ error: 'Try another location.' }),
      });

    const user = userEvent.setup();
    render(<HomePage />);
    await user.type(screen.getByRole('textbox', { name: 'Address or location' }), 'New York');
    await user.click(screen.getByRole('button', { name: 'Search Location' }));
    const button = await screen.findByRole('button', { name: 'Generate Running Route' });

    jest.useFakeTimers();
    await act(async () => { fireEvent.click(button); });
    expect(screen.getByRole('alert')).toHaveTextContent('Error 422: Try another location.');
    act(() => { jest.advanceTimersByTime(9999); });
    expect(screen.getByRole('alert')).toBeVisible();
    act(() => { jest.advanceTimersByTime(1); });
    act(() => { jest.advanceTimersByTime(1000); });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('displays error when location is not found', async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      json: async () => [],
    });

    const user = userEvent.setup();
    render(<HomePage />);
    const input = screen.getByTestId('address-input').querySelector('input') as HTMLInputElement;
    const button = screen.getByTestId('search-button');

    await user.type(input, 'XyzNotAPlace123');
    fireEvent.click(button);

    await waitFor(() => {
      expect(screen.getByTestId('error-message')).toHaveTextContent('Location not found');
    });
  });

  it('displays error when API call fails', async () => {
    (global.fetch as jest.Mock).mockRejectedValueOnce(new Error('Network error'));

    const user = userEvent.setup();
    render(<HomePage />);
    const input = screen.getByTestId('address-input').querySelector('input') as HTMLInputElement;
    const button = screen.getByTestId('search-button');

    await user.type(input, 'New York');
    fireEvent.click(button);

    await waitFor(() => {
      expect(screen.getByTestId('error-message')).toHaveTextContent('Failed to fetch location');
    });
  });

  it('shows loading state while fetching', async () => {
    (global.fetch as jest.Mock).mockImplementationOnce(
      () => new Promise((resolve) => setTimeout(() => resolve({ json: async () => [] }), 100))
    );

    const user = userEvent.setup();
    render(<HomePage />);
    const input = screen.getByTestId('address-input').querySelector('input') as HTMLInputElement;
    const button = screen.getByTestId('search-button');

    await user.type(input, 'New York');
    fireEvent.click(button);

    expect(button).toHaveTextContent('Searching...');
    expect(button).toBeDisabled();

    await waitFor(() => {
      expect(button).toHaveTextContent('Search Location');
      expect(button).not.toBeDisabled();
    });
  });

  it('does not submit when input is empty', async () => {
    render(<HomePage />);
    const button = screen.getByTestId('search-button');

    fireEvent.click(button);

    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('clears previous location when new search fails', async () => {
    const mockSuccessResponse = [
      {
        lat: '40.7128',
        lon: '-74.0060',
        display_name: 'New York, United States',
      },
    ];
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      json: async () => mockSuccessResponse,
    });

    const user = userEvent.setup();
    render(<HomePage />);
    const input = screen.getByTestId('address-input').querySelector('input') as HTMLInputElement;
    const button = screen.getByTestId('search-button');

    await user.type(input, 'New York');
    fireEvent.click(button);

    await waitFor(() => {
      expect(screen.getByTestId('location-result')).toBeInTheDocument();
    });

    (global.fetch as jest.Mock).mockResolvedValueOnce({
      json: async () => [],
    });

    await user.clear(input);
    await user.type(input, 'XyzNotAPlace123');
    fireEvent.click(button);

    await waitFor(() => {
      expect(screen.queryByTestId('location-result')).not.toBeInTheDocument();
      expect(screen.getByTestId('error-message')).toHaveTextContent('Location not found');
    });
  });
});
