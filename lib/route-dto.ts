export interface RouteStartPoint {
  lat: number;
  lon: number;
}

export interface RouteRequest {
  startPoint: RouteStartPoint;
}

export interface RouteResponse {
  distanceMeters: number;
  targetDistanceMeters: number;
  waypoints: Array<{
    lat: number;
    lon: number;
  }>;
}

export interface SavedRoute extends RouteResponse {
  id: string;
  name: string | null;
  notes: string;
  startPoint: RouteStartPoint;
}

export type SaveRouteRequest = Omit<SavedRoute, 'id'>;

export interface UpdateSavedRouteRequest {
  name?: string | null;
  notes?: string;
}

export interface GpxRequest {
  waypoints: Array<{
    lat: number;
    lon: number;
  }>;
}
