import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Location } from '../../common/types';
import {
  estimatedGeometry,
  haversineKm,
  round,
} from '../../common/utils';

export interface RouteEstimate {
  distanceKm: number;
  durationHours: number;
  geometry: [number, number][];
  source: 'osrm' | 'estimated';
  notice: string;
}

@Injectable()
export class RoutingService {
  private readonly logger = new Logger(RoutingService.name);
  private readonly cache = new Map<string, RouteEstimate>();

  constructor(private readonly config: ConfigService) {}

  private chainDistance(origin: Location, waypoints: Location[], destination: Location) {
    const chain = [origin, ...waypoints, destination];
    let distance = 0;
    for (let i = 1; i < chain.length; i++) {
      distance += haversineKm(chain[i - 1], chain[i]);
    }
    return distance;
  }

  async estimate(
    origin: Location,
    destination: Location,
    waypoints: Location[] = [],
  ): Promise<RouteEstimate> {
    const key = [origin.id, ...waypoints.map((w) => w.id), destination.id].join('>');
    const cached = this.cache.get(key);
    if (cached) return cached;

    const baseUrl = this.config.get<string>('osrmBaseUrl') ?? '';
    if (!baseUrl) return this.fallback(origin, destination, waypoints);

    const coordinates = [origin, ...waypoints, destination]
      .map((point) => `${point.lng},${point.lat}`)
      .join(';');
    const url = `${baseUrl.replace(/\/$/, '')}/route/v1/driving/${coordinates}?overview=simplified&geometries=geojson&steps=false`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = (await response.json()) as {
        code: string;
        routes?: {
          distance: number;
          duration: number;
          geometry: { coordinates: [number, number][] };
        }[];
      };
      if (payload.code !== 'Ok' || !payload.routes?.length) {
        throw new Error(`OSRM code ${payload.code}`);
      }
      const route = payload.routes[0];
      const geometry = route.geometry.coordinates.map(
        ([lng, lat]) => [round(lat, 5), round(lng, 5)] as [number, number],
      );
      const result: RouteEstimate = {
        distanceKm: round(route.distance / 1000, 1),
        durationHours: round(route.duration / 3600, 2),
        geometry:
          geometry.length > 600
            ? geometry.filter(
                (_, index) => index % Math.ceil(geometry.length / 600) === 0,
              )
            : geometry,
        source: 'osrm',
        notice: 'Road distance and geometry retrieved from the configured OSRM routing service. Duration is a car reference; truck time is simulated separately.',
      };
      this.cache.set(key, result);
      return result;
    } catch (error) {
      this.logger.warn(
        `Routing provider unavailable (${(error as Error).message}); using labelled estimate.`,
      );
      const fallback = this.fallback(origin, destination, waypoints);
      this.cache.set(key, fallback);
      return fallback;
    } finally {
      clearTimeout(timer);
    }
  }

  private fallback(
    origin: Location,
    destination: Location,
    waypoints: Location[],
  ): RouteEstimate {
    const straight = this.chainDistance(origin, waypoints, destination);
    const distanceKm = round(straight * 1.18, 1);
    return {
      distanceKm,
      durationHours: round(distanceKm / 55, 2),
      geometry: estimatedGeometry(origin, destination, waypoints),
      source: 'estimated',
      notice:
        'No live routing provider was available. This is a geodesic road-distance estimate (great-circle distance × 1.18) and must not be treated as a verified road route.',
    };
  }
}
