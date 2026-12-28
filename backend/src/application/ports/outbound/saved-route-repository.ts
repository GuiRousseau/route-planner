import type { RouteCoordinate } from '../inbound/route-generator.ts';

export interface SavedRouteInput {
  name: string | null;
  notes: string;
  startPoint: RouteCoordinate;
  distanceMeters: number;
  targetDistanceMeters: number;
  waypoints: RouteCoordinate[];
}

export interface SavedRoute extends SavedRouteInput {
  id: string;
}

export interface SavedRouteRepository {
  create(userId: string, route: SavedRouteInput): Promise<SavedRoute>;
  list(userId: string, search?: string): Promise<SavedRoute[]>;
  get(userId: string, id: string): Promise<SavedRoute | null>;
  update(userId: string, id: string, changes: Partial<Pick<SavedRouteInput, 'name' | 'notes'>>): Promise<SavedRoute | null>;
  delete(userId: string, id: string): Promise<boolean>;
  deleteByUserId(userId: string): Promise<void>;
}
