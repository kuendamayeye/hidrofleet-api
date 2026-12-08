import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthUser, Location, Route } from '../../common/types';
import { newId, nowIso, round } from '../../common/utils';
import { DatabaseService } from '../../database/database.service';
import {
  CreateRouteDto,
  EstimateRouteDto,
  UpdateRouteDto,
} from './routes.dto';
import { RoutingService } from './routing.service';

@Injectable()
export class RoutesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly routing: RoutingService,
  ) {}

  private location(id: string): Location {
    const location = this.db.findById<Location>('locations', id);
    if (!location) throw new BadRequestException(`Location ${id} not found`);
    return location;
  }

  private enrich(route: Route) {
    return {
      ...route,
      originName: this.db.findById<Location>('locations', route.originId)?.name,
      destinationName: this.db.findById<Location>('locations', route.destinationId)?.name,
      waypointNames: route.waypointIds
        .map((id) => this.db.findById<Location>('locations', id)?.name)
        .filter(Boolean),
      tripCount: this.db
        .collection('trips')
        .filter((trip) => trip.routeId === route.id).length,
    };
  }

  list(organizationId: string) {
    return this.db
      .collection('routes')
      .filter((route) => route.organizationId === organizationId)
      .map((route) => this.enrich(route))
      .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''));
  }

  detail(organizationId: string, id: string) {
    const route = this.db.findById<Route>('routes', id);
    if (!route || route.organizationId !== organizationId) {
      throw new NotFoundException('Route not found');
    }
    return this.enrich(route);
  }

  async estimate(organizationId: string, dto: EstimateRouteDto) {
    if (dto.originId === dto.destinationId) {
      throw new BadRequestException('Origin and destination must differ');
    }
    const origin = this.location(dto.originId);
    const destination = this.location(dto.destinationId);
    const waypoints = (dto.waypointIds ?? []).map((id) => this.location(id));
    const estimate = await this.routing.estimate(origin, destination, waypoints);
    if (estimate.source === 'estimated') {
      // Prefer a stored corridor with real geometry (e.g. Luanda–Huambo demo).
      const stored = this.db
        .collection('routes')
        .find(
          (route) =>
            route.organizationId === organizationId &&
            route.originId === dto.originId &&
            route.destinationId === dto.destinationId &&
            route.source !== 'estimated',
        );
      if (stored) {
        return {
          originName: origin.name,
          destinationName: destination.name,
          distanceKm: stored.distanceKm,
          durationHours: stored.durationHours,
          geometry: stored.geometry,
          source: stored.source,
          notice:
            'Live routing was unavailable; using the saved demonstration corridor geometry. Confirm distance before operational use.',
          routeId: stored.id,
        };
      }
    }
    return {
      originName: origin.name,
      destinationName: destination.name,
      ...estimate,
      routeId: null,
    };
  }

  async create(organizationId: string, dto: CreateRouteDto, user: AuthUser) {
    if (dto.originId === dto.destinationId) {
      throw new BadRequestException('Origin and destination must differ');
    }
    const origin = this.location(dto.originId);
    const destination = this.location(dto.destinationId);
    const waypointIds = dto.waypointIds ?? [];
    const waypoints = waypointIds.map((id) => this.location(id));
    let distanceKm = dto.distanceKm;
    let durationHours = dto.durationHours;
    let geometry = dto.geometry;
    let source = dto.source ?? 'manual';
    let notice: string | undefined;

    if (!distanceKm || !geometry || geometry.length < 2) {
      const estimate = await this.routing.estimate(origin, destination, waypoints);
      distanceKm = distanceKm ?? estimate.distanceKm;
      durationHours = durationHours ?? estimate.durationHours;
      geometry = geometry ?? estimate.geometry;
      source = estimate.source;
      notice = estimate.notice;
    }
    if (!distanceKm || !geometry) {
      throw new BadRequestException('Could not determine route distance or geometry');
    }
    const route: Route = {
      id: newId('rte'),
      organizationId,
      name: dto.name?.trim() || `${origin.name} → ${destination.name}`,
      originId: dto.originId,
      destinationId: dto.destinationId,
      waypointIds,
      distanceKm: round(distanceKm, 1),
      durationHours: round(durationHours ?? distanceKm / 55, 2),
      source,
      geometry,
      notes: dto.notes?.trim() || notice,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    this.db.insert('routes', route);
    this.db.audit(user, 'create', 'route', route.id);
    return this.enrich(route);
  }

  update(organizationId: string, id: string, dto: UpdateRouteDto) {
    const route = this.db.findById<Route>('routes', id);
    if (!route || route.organizationId !== organizationId) {
      throw new NotFoundException('Route not found');
    }
    const updated = this.db.update('routes', id, {
      ...dto,
      source: dto.distanceKm !== undefined ? 'manual' : route.source,
      updatedAt: nowIso(),
    });
    return this.enrich(updated as Route);
  }

  remove(organizationId: string, id: string) {
    const route = this.db.findById<Route>('routes', id);
    if (!route || route.organizationId !== organizationId) {
      throw new NotFoundException('Route not found');
    }
    const usedByTrips = this.db
      .collection('trips')
      .some((trip) => trip.routeId === id);
    if (usedByTrips) {
      throw new BadRequestException(
        'Route is referenced by trips and cannot be deleted',
      );
    }
    this.db.remove('routes', id);
    return { message: 'Route removed' };
  }
}
